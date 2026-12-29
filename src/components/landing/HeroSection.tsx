import React, { useEffect, useRef } from 'react';
import { motion, MotionValue, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { ArrowRight, Check, Eye, ChevronRight } from 'lucide-react';
import { useProtocol } from '../../context/ProtocolContext';
import { ALL_CHAINS } from '../../config/chains';
import { formatPercent, formatTokenPrice } from '../../utils/format';
import type { TradeTab } from '../../utils/tradeTab';
import { TokenIcon } from '../common/TokenIcon';
import { BrandHero } from '../common/BrandLogo';
import { StringField } from './StringField';
import { MarketPreview } from './MarketPreview';
import { DotGlyph, PillButton, Reveal, SectionTag } from './parts';

const EASE = [0.16, 1, 0.3, 1] as const;
const mainnetCount = ALL_CHAINS.filter((c) => !c.testnet).length;
const testnetCount = ALL_CHAINS.length - mainnetCount;

const PANEL_COUNT = 3;

/** One of the panels that slide over each other; earlier ones shrink back as the next arrives. */
const StackPanel: React.FC<{
  index: number;
  progress: MotionValue<number>;
  title: string;
  body: string;
  cta: string;
  onClick: () => void;
  children?: React.ReactNode;
}> = ({ index, progress, title, body, cta, onClick, children }) => {
  const reduceMotion = useReducedMotion();
  const end = reduceMotion ? 1 : 1 - (PANEL_COUNT - 1 - index) * 0.045;
  const scale = useTransform(progress, [index / PANEL_COUNT, 1], [1, end]);

  return (
    <div className="stack-panel" style={{ top: `calc(5.5rem + ${index * 22}px)` }}>
      <motion.div
        style={{ scale, transformOrigin: '50% 0%' }}
        className="landing-panel rounded-2xl border border-[var(--border-app)] p-5 sm:p-10 grid md:grid-cols-2 gap-8 md:gap-14 items-center md:min-h-[430px]"
      >
        <div className="min-w-0">{children}</div>
        <div className="space-y-6">
          <h3 className="landing-display text-2xl sm:text-3xl font-semibold text-[var(--text-primary)] leading-tight text-balance">
            {title}
          </h3>
          <p className="text-base leading-relaxed text-[var(--text-secondary)] border-y border-[var(--border-app)] py-5 max-w-[56ch]">
            {body}
          </p>
          <PillButton onClick={onClick}>{cta}</PillButton>
        </div>
      </motion.div>
    </div>
  );
};

export const HeroSection: React.FC = () => {
  const { setActiveView, tokens } = useProtocol();
  const reduceMotion = useReducedMotion();

  const stackRef = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress: stackProgress } = useScroll({ target: stackRef, offset: ['start 88px', 'end end'] });

  // A section that is off screen pauses its looping animations, so scrolling stays light.
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const seen = new IntersectionObserver(
      (entries) =>
        entries.forEach(({ target, isIntersecting }) => {
          target.toggleAttribute('data-paused', !isIntersecting);
          target.querySelectorAll('svg').forEach((svg) => (isIntersecting ? svg.unpauseAnimations() : svg.pauseAnimations()));
        }),
      { rootMargin: '80px 0px' }
    );
    root.querySelectorAll(':scope > section').forEach((section) => seen.observe(section));
    return () => seen.disconnect();
  }, []);

  const openTrade = (tab: TradeTab) => {
    setActiveView('swap');
    window.dispatchEvent(new CustomEvent('saydex_trade_tab', { detail: tab }));
  };

  const tools = [
    { glyph: 'swap', title: 'Swap', body: 'Get an on-chain quote, set a limit price and see the price history of a pair.', cta: 'Open swap', action: () => openTrade('swap') },
    { glyph: 'send', title: 'Send', body: 'Transfer tokens to any address, with your saved and recent recipients at hand.', cta: 'Open send', action: () => openTrade('send') },
    { glyph: 'wallet', title: 'Portfolio', body: 'See balances and activity, or watch any address without connecting a wallet.', cta: 'View portfolio', action: () => setActiveView('portfolio') },
    { glyph: 'shield', title: 'Bridge', body: 'Move tokens to another network, or swap them on the way, with one transaction from your wallet.', cta: 'Open bridge', action: () => openTrade('bridge') },
  ] as const;

  // A 24h change of exactly 0 means the live feed has not covered the token.
  const feed = tokens.filter((t) => t.chainId === 1 && t.priceUSD > 0 && t.change24h !== 0).slice(0, 14);

  return (
    <div ref={rootRef} className="landing relative overflow-x-clip">
      {/* Hero */}
      <section className="relative">
        <StringField className="landing-strings absolute inset-x-0 top-0 w-full h-[640px] sm:h-[720px]" />
        <div className="relative max-w-6xl mx-auto px-4 sm:px-6 pt-12 sm:pt-16 pb-16">
          <div className="text-center">
            <motion.div
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.9, ease: EASE }}
              className="mb-8"
            >
              <BrandHero />
            </motion.div>
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.1 }}
              className="text-sm font-medium text-[var(--text-secondary)]"
            >
              <span className="text-[var(--primary)]">{tokens.length}</span> tokens listed
              <span className="mx-2 text-[var(--text-tertiary)]">•</span>
              <span className="text-[var(--primary)]">Uniswap</span> V3 and V4 routing
            </motion.p>

            <h1 className="landing-display mt-5 text-[clamp(2rem,12vw,2.6rem)] sm:text-6xl lg:text-7xl font-semibold leading-[1.08] text-[var(--text-primary)]">
              <motion.span
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, ease: EASE }}
                className="inline-block"
              >
                /Swap tokens
              </motion.span>{' '}
              <span className="relative inline-block whitespace-nowrap px-3">
                <motion.span
                  aria-hidden="true"
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: 1 }}
                  transition={{ duration: 0.9, delay: 0.45, ease: EASE }}
                  className="landing-select absolute inset-0 origin-left"
                />
                <span aria-hidden="true" className="landing-caret absolute left-0 inset-y-0 w-px bg-[var(--primary)]" />
                {/* Uncovers one letter at a time, so nothing around it moves. */}
                <motion.span
                  initial={{ clipPath: 'inset(-10% 100% -20% 0%)' }}
                  animate={{ clipPath: 'inset(-10% 0% -20% 0%)' }}
                  transition={{ duration: reduceMotion ? 0 : 0.95, delay: reduceMotion ? 0 : 0.5, ease: 'linear' }}
                  className="landing-gradient relative inline-block"
                >
                  on {mainnetCount} networks
                </motion.span>
              </span>
            </h1>

            <motion.div
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.6, delay: 0.7, ease: EASE }}
            >
              <p className="mt-6 text-base sm:text-lg leading-relaxed text-[var(--text-secondary)] max-w-xl mx-auto text-balance">
                Get a quote from the pool, check the token's contract, and sign from your own wallet. Saydex never holds your funds.
              </p>
              <div className="mt-8 flex flex-wrap items-center justify-center gap-x-6 gap-y-3">
                <PillButton onClick={() => openTrade('swap')}>Start trading</PillButton>
                <button
                  type="button"
                  onClick={() => setActiveView('explore')}
                  className="min-h-[44px] text-base font-semibold text-[var(--text-primary)] hover:text-[var(--primary)] transition-colors cursor-pointer"
                >
                  Explore tokens
                </button>
              </div>
            </motion.div>
          </div>

          <motion.div
            initial={{ opacity: 0, y: 60 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.9, delay: 0.75, ease: EASE }}
            className="mt-16 sm:mt-20"
          >
            <MarketPreview onTrade={() => openTrade('swap')} />
          </motion.div>
        </div>
      </section>

      {/* Tools */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
        <Reveal className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="landing-display text-3xl sm:text-4xl font-semibold leading-tight text-[var(--text-primary)]">
            Four tools, <br />
            <span className="landing-gradient">/one wallet</span>
          </h2>
          <SectionTag index="02" label="Tools" />
        </Reveal>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {tools.map((tool, i) => (
            <Reveal key={tool.title} delay={i * 0.08} className="h-full">
              <button
                type="button"
                onClick={tool.action}
                className="landing-card group w-full h-full sm:min-h-[320px] p-5 text-left flex flex-col cursor-pointer"
              >
                <span className="flex items-start justify-between">
                  <DotGlyph name={tool.glyph} />
                  <span className="landing-display text-sm text-[var(--text-tertiary)]">/00{i + 1}</span>
                </span>
                <span className="landing-display mt-6 pb-4 border-b border-[var(--border-app)] text-xl font-semibold text-[var(--text-primary)]">
                  {tool.title}
                </span>
                <span className="mt-4 sm:mt-auto pt-2 text-sm leading-relaxed text-[var(--text-secondary)]">{tool.body}</span>
                <span className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--primary)]">
                  {tool.cta}
                  <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1" />
                </span>
              </button>
            </Reveal>
          ))}
        </div>
      </section>

      {/* Custody */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid md:grid-cols-2 gap-10">
        <Reveal className="flex flex-col justify-between gap-10">
          <SectionTag index="03" label="Custody" />
          <div className="hidden md:block w-44" aria-hidden="true">
            <svg viewBox="0 0 180 180">
              <circle cx="90" cy="90" r="89" fill="var(--landing-tile)" stroke="var(--border-app)" />
              <g className="landing-dial">
                {Array.from({ length: 17 }, (_, i) => (
                  <circle key={i} cx="90" cy={10 + i * 10} r={0.6 + Math.abs(i - 8) * 0.26} fill="var(--primary)" />
                ))}
              </g>
            </svg>
          </div>
        </Reveal>
        <div>
          <Reveal>
            <h2 className="landing-display text-3xl sm:text-4xl font-semibold leading-tight text-[var(--text-primary)] text-balance">
              Your keys stay <span className="landing-gradient">in your wallet</span>
            </h2>
            <p className="mt-6 text-base leading-relaxed text-[var(--text-secondary)] max-w-[52ch]">
              Saydex prepares a transaction and your wallet asks you to sign it. Nothing moves until you approve, and there is no account to deposit into.
            </p>
          </Reveal>
          <div className="mt-10 pr-3 flex max-w-md">
            {[
              { value: mainnetCount, label: 'networks' },
              { value: testnetCount, label: 'testnets' },
              { value: 4, label: 'fee tiers' },
            ].map((fact, i) => (
              <Reveal key={fact.label} delay={i * 0.12} className="flex-1 -mr-3">
                <div className="aspect-square rounded-full border border-[var(--border-strong)] flex flex-col items-center justify-center">
                  <span className="landing-display text-3xl sm:text-4xl font-semibold tabular-nums text-[var(--text-primary)]">{fact.value}</span>
                  <span className="text-xs sm:text-sm text-[var(--text-secondary)]">{fact.label}</span>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      {/* Live prices */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid md:grid-cols-2 gap-10 items-center">
        <Reveal>
          <SectionTag index="04" label="Live prices" />
          <h2 className="landing-display mt-6 text-3xl sm:text-4xl font-semibold leading-tight text-[var(--text-primary)]">
            Market prices, <br />
            <span className="landing-gradient">/as they move</span>
          </h2>
          <p className="mt-6 pt-6 border-t border-[var(--border-app)] text-base leading-relaxed text-[var(--text-secondary)] max-w-[52ch]">
            Prices refresh while the page is open. When a token has no market, Saydex says so instead of showing a guess.
          </p>
          <button
            type="button"
            onClick={() => setActiveView('explore')}
            className="group mt-6 inline-flex items-center gap-3 text-base font-semibold text-[var(--text-primary)] cursor-pointer"
          >
            <span className="w-11 h-11 rounded-full bg-[var(--primary)] text-[var(--on-primary)] flex items-center justify-center transition-transform duration-300 group-hover:translate-x-1">
              <ChevronRight className="w-5 h-5" />
            </span>
            See all tokens
          </button>
        </Reveal>

        <div className="flex items-center gap-4 sm:gap-6">
          <svg viewBox="0 0 130 420" className="h-[340px] sm:h-[420px] w-auto shrink-0" aria-hidden="true">
            {Array.from({ length: 41 }, (_, i) => {
              const y = 10 + i * 10;
              // Ticks follow the bulge of the curve beside them.
              const edge = 112 - 62 * Math.exp(-(((y - 210) / 62) ** 2));
              const long = i % 10 === 0;
              return (
                <line key={i} x1={edge - (long ? 40 : 14)} x2={edge - 6} y1={y} y2={y} stroke="var(--primary)" strokeOpacity={long ? 0.9 : 0.3} />
              );
            })}
            <path id="landing-curve" d="M112 0 V95 C112 150 50 160 50 210 C50 260 112 270 112 325 V420" fill="none" stroke="var(--primary)" strokeOpacity="0.55" strokeWidth="1.5" />
            <circle cx="98" cy="210" r="20" fill="var(--primary-subtle)" stroke="var(--primary)" strokeOpacity="0.4" />
            <circle cx="98" cy="210" r="5" fill="var(--primary)" className="landing-dot" />
            {!reduceMotion && (
              <circle r="4" fill="var(--primary)">
                <animateMotion dur="6s" repeatCount="indefinite">
                  <mpath href="#landing-curve" />
                </animateMotion>
              </circle>
            )}
          </svg>
          <div className="landing-feed relative h-[260px] flex-1 min-w-0 overflow-hidden">
            <ul className={reduceMotion ? '' : 'landing-feed-track'}>
              {(reduceMotion ? feed : [...feed, ...feed]).map((t, i) => (
                <li key={`${t.symbol}-${i}`} aria-hidden={i >= feed.length} className="h-12 flex items-center gap-2.5 text-sm sm:text-base">
                  <TokenIcon symbol={t.symbol} icon={t.icon} size="sm" />
                  <span className="font-semibold text-[var(--primary)]">{t.symbol}</span>
                  <span className="tabular-nums text-[var(--text-primary)]">{formatTokenPrice(t.priceUSD)}</span>
                  <span className={`text-xs sm:text-sm tabular-nums ${t.change24h < 0 ? 'text-[var(--error)]' : 'text-[var(--success)]'}`}>
                    {formatPercent(t.change24h)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* Before you sign */}
      <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20">
        <Reveal className="text-center flex flex-col items-center">
          <SectionTag index="05" label="Before you sign" />
          <h2 className="landing-display mt-4 text-3xl sm:text-5xl font-semibold leading-tight text-[var(--text-primary)]">
            Know what you <span className="landing-gradient">/agree to</span>
          </h2>
        </Reveal>

        <div ref={stackRef} className="mt-12">
          <StackPanel
            index={0}
            progress={stackProgress}
            title="Quotes come from the pool"
            body="Saydex asks the Uniswap quoter what your trade would return, and shows the rate, fee and minimum you will receive. With no quote and no market price, the swap button stays off."
            cta="Get a quote"
            onClick={() => openTrade('swap')}
          >
            <svg viewBox="0 0 360 220" className="w-full" role="img" aria-label="A swap route from ETH through a pool to USDC">
              <path d="M70 110 H290" stroke="var(--border-strong)" strokeWidth="1.5" />
              <path d="M70 110 H290" stroke="var(--primary)" strokeWidth="2" className="landing-flow" />
              {[
                { x: 56, r: 40, a: 'ETH', b: 'You sell' },
                { x: 180, r: 50, a: 'Pool', b: '0.05% fee' },
                { x: 304, r: 40, a: 'USDC', b: 'You get' },
              ].map((n) => (
                <g key={n.a} textAnchor="middle">
                  <circle cx={n.x} cy="110" r={n.r} fill="var(--bg-surface-elevated)" stroke="var(--primary)" strokeOpacity="0.45" />
                  <text x={n.x} y="108" fontSize="16" fontWeight="600" fill="var(--text-primary)">{n.a}</text>
                  <text x={n.x} y="126" fontSize="12" fill="var(--text-secondary)">{n.b}</text>
                </g>
              ))}
            </svg>
          </StackPanel>

          <StackPanel
            index={1}
            progress={stackProgress}
            title="Contracts are scanned"
            body="Where GoPlus covers the network, each listed token shows what its scan found. A token with no scan is marked “Not checked”, never safe by default."
            cta="Check a token"
            onClick={() => setActiveView('explore')}
          >
            <ul className="space-y-2.5">
              {['Buy and sell tax', 'Honeypot behaviour', 'Verified source code', 'Owner permissions'].map((item, i) => (
                <motion.li
                  key={item}
                  initial={{ opacity: 0, x: -24 }}
                  whileInView={{ opacity: 1, x: 0 }}
                  viewport={{ once: true, margin: '0px 0px -20% 0px' }}
                  transition={{ duration: 0.5, delay: 0.15 + i * 0.14, ease: EASE }}
                  className="landing-tile rounded-xl px-4 h-14 flex items-center gap-3 text-sm sm:text-base font-medium text-[var(--text-primary)]"
                >
                  <span className="w-7 h-7 rounded-full bg-[var(--primary-subtle)] text-[var(--primary)] flex items-center justify-center">
                    <Check className="w-4 h-4" />
                  </span>
                  {item}
                </motion.li>
              ))}
            </ul>
          </StackPanel>

          <StackPanel
            index={2}
            progress={stackProgress}
            title="Watch any address first"
            body="Paste an address to see its balances and activity without connecting. Connect a wallet only when you are ready to sign something."
            cta="Open portfolio"
            onClick={() => setActiveView('portfolio')}
          >
            <div className="relative mx-auto w-56 aspect-square flex items-center justify-center" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <span key={i} className="landing-ring absolute inset-0 rounded-full border border-[var(--primary)]" style={{ animationDelay: `${i * 1.2}s` }} />
              ))}
              <span className="relative w-24 h-24 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-strong)] flex items-center justify-center text-[var(--primary)]">
                <Eye className="w-9 h-9" strokeWidth={1.5} />
              </span>
            </div>
          </StackPanel>
        </div>
      </section>

      {/* Closing */}
      <section className="relative overflow-hidden">
        <div className="relative z-10 max-w-3xl mx-auto px-4 pt-20 sm:pt-28 pb-44 text-center">
          <Reveal>
            <h2 className="landing-display text-4xl sm:text-6xl font-semibold leading-[1.08] text-[var(--text-primary)] text-balance">
              Make your <span className="landing-gradient">first swap</span>
            </h2>
            <p className="mt-5 mb-8 text-base sm:text-lg text-[var(--text-secondary)]">Try it on a testnet first if you are new to this.</p>
            <PillButton onClick={() => openTrade('swap')}>Start trading</PillButton>
          </Reveal>
        </div>
        <div aria-hidden="true" className="landing-horizon absolute inset-x-0 bottom-0 h-40" />
      </section>
    </div>
  );
};
