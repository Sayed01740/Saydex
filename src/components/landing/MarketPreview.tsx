import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion, useScroll, useTransform } from 'motion/react';
import { ArrowDown } from 'lucide-react';
import { Token } from '../../types';
import { useProtocol } from '../../context/ProtocolContext';
import { fetchPairHistory } from '../../services/priceHistoryService';
import { formatPercent, formatRate, formatTokenPrice, marketRate } from '../../utils/format';
import { TokenIcon } from '../common/TokenIcon';

const CHART_W = 600;
const CHART_H = 170;

const Change: React.FC<{ value: number }> = ({ value }) => (
  <span className={`text-xs font-semibold tabular-nums ${value < 0 ? 'text-[var(--error)]' : 'text-[var(--success)]'}`}>
    {formatPercent(value)}
  </span>
);

/** The panel under the headline. It tilts flat as the page scrolls and shows live market data. */
export const MarketPreview: React.FC<{ onTrade: () => void }> = ({ onTrade }) => {
  const { tokens } = useProtocol();
  const reduceMotion = useReducedMotion();
  const ref = useRef<HTMLDivElement | null>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start end', 'start 25%'] });
  const rotateX = useTransform(scrollYProgress, [0, 1], [reduceMotion ? 0 : 22, 0]);
  const scale = useTransform(scrollYProgress, [0, 1], [reduceMotion ? 1 : 0.94, 1]);

  const find = (symbol: string): Token | undefined => tokens.find((t) => t.chainId === 1 && t.symbol === symbol);
  const eth = find('ETH');
  const usdc = find('USDC');
  const cards = ['WBTC', 'ETH', 'LINK'].map(find).filter((t): t is Token => Boolean(t));

  const [prices, setPrices] = useState<number[]>([]);
  useEffect(() => {
    if (!eth || !usdc) return;
    const controller = new AbortController();
    fetchPairHistory(eth, usdc, '1D', controller.signal)
      .then((points) => {
        if (!controller.signal.aborted) setPrices(points.map((p) => p.price));
      })
      .catch(() => {});
    return () => controller.abort();
  }, [eth?.address, usdc?.address]);

  const line = useMemo(() => {
    if (prices.length < 2) return '';
    const low = Math.min(...prices);
    const span = Math.max(...prices) - low || 1;
    return prices
      .map((p, i) => {
        const x = (i / (prices.length - 1)) * CHART_W;
        const y = CHART_H - 12 - ((p - low) / span) * (CHART_H - 24);
        return `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(' ');
  }, [prices]);

  const rate = marketRate(eth, usdc);

  return (
    <div ref={ref} className="[perspective:1400px]">
      <motion.div
        style={{ rotateX, scale, transformOrigin: '50% 0%' }}
        className="landing-panel relative rounded-2xl border border-[var(--border-app)] overflow-hidden"
      >
        <div aria-hidden="true" className="landing-panel-glow" />
        <div className="relative grid lg:grid-cols-[1fr_18.75rem] gap-3 p-3 sm:p-5">
          <div className="space-y-3 min-w-0">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {cards.map((t) => (
                <div key={t.symbol} className="landing-tile rounded-xl p-3.5 flex sm:block items-center justify-between">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <TokenIcon symbol={t.symbol} icon={t.icon} size="md" />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-[var(--text-primary)] truncate">{t.name}</div>
                      <div className="text-xs text-[var(--text-tertiary)]">{t.symbol}</div>
                    </div>
                  </div>
                  <div className="sm:mt-4 flex flex-col sm:flex-row items-end sm:items-baseline sm:justify-between gap-x-2">
                    <span className="text-lg font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatTokenPrice(t.priceUSD)}
                    </span>
                    {t.priceUSD > 0 && <Change value={t.change24h} />}
                  </div>
                </div>
              ))}
            </div>

            <div className="landing-tile rounded-xl p-4">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-semibold text-[var(--text-primary)]">ETH / USDC</span>
                <span className="text-xs text-[var(--text-tertiary)]">Last 24 hours</span>
              </div>
              <svg
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                preserveAspectRatio="none"
                className="mt-3 w-full h-32 sm:h-44"
                role="img"
                aria-label="ETH price in USDC over the last 24 hours"
              >
                <defs>
                  <linearGradient id="landing-area" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="var(--primary)" stopOpacity="0" />
                  </linearGradient>
                </defs>
                {line && (
                  <>
                    <motion.path
                      d={`${line} L${CHART_W} ${CHART_H} L0 ${CHART_H} Z`}
                      fill="url(#landing-area)"
                      initial={{ opacity: 0 }}
                      whileInView={{ opacity: 1 }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.8, delay: 1 }}
                    />
                    <motion.path
                      d={line}
                      fill="none"
                      stroke="var(--primary)"
                      strokeWidth="2"
                      vectorEffect="non-scaling-stroke"
                      initial={{ opacity: 0 }}
                      whileInView={{ opacity: 1 }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.8 }}
                    />
                    {/* Uncovers the line from left to right. */}
                    <motion.rect
                      y="0"
                      width={CHART_W}
                      height={CHART_H}
                      fill="var(--landing-tile)"
                      initial={{ x: 0 }}
                      whileInView={{ x: CHART_W }}
                      viewport={{ once: true }}
                      transition={{ duration: 1.6, ease: 'easeInOut' }}
                    />
                  </>
                )}
              </svg>
            </div>
          </div>

          <div className="landing-tile rounded-xl p-4 flex flex-col gap-2">
            <span className="text-sm font-semibold text-[var(--text-primary)]">Swap</span>
            {[
              { label: 'Sell', amount: '1', token: eth },
              { label: 'Buy', amount: formatRate(rate), token: usdc },
            ].map((side, i) => (
              <React.Fragment key={side.label}>
                {i === 1 && <ArrowDown className="w-4 h-4 mx-auto text-[var(--primary)]" />}
                <div className="rounded-xl p-3.5 bg-[var(--bg-subtle)] border border-[var(--border-app)]">
                  <div className="text-xs text-[var(--text-tertiary)]">{side.label}</div>
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="text-2xl font-medium tabular-nums text-[var(--text-primary)] truncate">{side.amount}</span>
                    {side.token && (
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
                        <TokenIcon symbol={side.token.symbol} icon={side.token.icon} size="sm" />
                        {side.token.symbol}
                      </span>
                    )}
                  </div>
                </div>
              </React.Fragment>
            ))}
            <p className="text-xs text-[var(--text-tertiary)]">At the current market price, before fees.</p>
            <button
              type="button"
              onClick={onTrade}
              className="mt-auto min-h-[44px] rounded-xl bg-[var(--primary)] hover:bg-[var(--primary-hover)] text-[var(--on-primary)] text-sm font-semibold transition-colors cursor-pointer"
            >
              Open the swap page
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
};
