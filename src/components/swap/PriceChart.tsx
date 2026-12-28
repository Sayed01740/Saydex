import { marketRate } from '../../utils/format';
import React, { useEffect, useState, useMemo } from 'react';
import { Token } from '../../types';
import { useProtocol } from '../../context/ProtocolContext';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, ReferenceLine } from 'recharts';
import { TrendingUp, TrendingDown, Bell, LineChart } from 'lucide-react';
import { fetchPairHistory, HistoryRange, PricePoint } from '../../services/priceHistoryService';

interface PriceChartProps {
  tokenIn?: Token;
  tokenOut?: Token;
  token0?: Token;
  token1?: Token;
  liveRate?: number;
  onOpenSetAlertModal?: (tokenIn?: Token, tokenOut?: Token) => void;
}

type Timeframe = HistoryRange;

export const PriceChart: React.FC<PriceChartProps> = (props) => {
  const { priceAlerts } = useProtocol();
  const [timeframe, setTimeframe] = useState<Timeframe>('1D');

  const inTok = props.tokenIn || props.token0;
  const outTok = props.tokenOut || props.token1;

  const currentTokenIn = inTok || { symbol: 'ETH', priceUSD: 0, change24h: 0 };

  const currentTokenOut = outTok || { symbol: 'USDC', priceUSD: 0, change24h: 0 };

  // Live real-time rate from on-chain quoter / swap quote, fallback to price ratio
  const liveTargetPrice = props.liveRate && props.liveRate > 0
    ? props.liveRate
    : marketRate(currentTokenIn, currentTokenOut);

  // Active alerts for this specific pair
  const pairAlerts = useMemo(() => {
    return priceAlerts.filter(
      (a) =>
        a.status === 'active' &&
        a.tokenInSymbol.toUpperCase() === currentTokenIn.symbol.toUpperCase() &&
        a.tokenOutSymbol.toUpperCase() === currentTokenOut.symbol.toUpperCase()
    );
  }, [priceAlerts, currentTokenIn.symbol, currentTokenOut.symbol]);

  const [history, setHistory] = useState<PricePoint[]>([]);
  const [status, setStatus] = useState<'loading' | 'ready' | 'empty'>('loading');

  useEffect(() => {
    if (!inTok || !outTok) return;
    const controller = new AbortController();
    setStatus('loading');
    setHoveredPoint(null);
    fetchPairHistory(inTok, outTok, timeframe, controller.signal)
      .then((points) => {
        if (controller.signal.aborted) return;
        setHistory(points);
        setStatus(points.length > 1 ? 'ready' : 'empty');
      })
      .catch(() => {
        if (!controller.signal.aborted) setStatus('empty');
      });
    return () => controller.abort();
  }, [inTok?.symbol, inTok?.address, inTok?.chainId, outTok?.symbol, outTok?.address, outTok?.chainId, timeframe]);

  const chartData = useMemo(
    () =>
      history.map((p) => {
        const time = new Date(p.timestamp);
        return {
          timestamp: p.timestamp,
          timeLabel:
            timeframe === '1D'
              ? time.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
              : time.toLocaleDateString([], { month: 'short', day: 'numeric' }),
          price: Number(p.price.toPrecision(7)),
        };
      }),
    [history, timeframe]
  );

  const [low, high] = useMemo(() => {
    const prices = chartData.map((p) => p.price);
    return prices.length ? [Math.min(...prices), Math.max(...prices)] : [0, 0];
  }, [chartData]);

  const formatRate = (value: number) =>
    value.toLocaleString(undefined, value > 10 ? { maximumFractionDigits: 2 } : { maximumSignificantDigits: 5 });

  const [hoveredPoint, setHoveredPoint] = useState<any | null>(null);

  const displayPrice = hoveredPoint
    ? hoveredPoint.price
    : parseFloat(liveTargetPrice.toFixed(liveTargetPrice > 10 ? 2 : 5));

  // Compute exact timeframe percentage gain/loss from chart data
  const timeframeChangePct = useMemo(() => {
    if (chartData.length < 2) return null;
    const first = chartData[0].price;
    const last = chartData[chartData.length - 1].price;
    if (first <= 0) return 0;
    const pct = ((last - first) / first) * 100;
    return parseFloat(pct.toFixed(2));
  }, [chartData]);

  return (
    <div className="glow-card bg-[var(--bg-surface)] border border-[var(--border-app)] rounded-2xl p-5 shadow-sm space-y-4">
      {/* Header Info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-[var(--text-secondary)]">
              {currentTokenIn.symbol} / {currentTokenOut.symbol}
            </span>
            {status === 'ready' && timeframeChangePct !== null && <span
              className={`inline-flex items-center gap-0.5 text-xs font-semibold px-2 py-0.5 rounded-md ${
                timeframeChangePct >= 0
                  ? 'bg-[var(--success-subtle)] text-[var(--success)]'
                  : 'bg-[var(--error-subtle)] text-[var(--error)]'
              }`}
            >
              {timeframeChangePct >= 0 ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
              <span>{timeframeChangePct >= 0 ? '+' : ''}{timeframeChangePct}% ({timeframe})</span>
            </span>}
          </div>

          <div className="flex items-baseline gap-2 mt-1">
            <h2 className="text-2xl sm:text-3xl font-semibold tracking-tight tabular-nums text-[var(--text-primary)]">
              {displayPrice > 0 ? displayPrice.toLocaleString(undefined, { maximumFractionDigits: 5 }) : 'No price'}
            </h2>
            <span className="text-xs text-[var(--text-tertiary)]">
              {currentTokenOut.symbol} per {currentTokenIn.symbol}
            </span>
          </div>
        </div>

        {/* Timeframe & View Toggles */}
        <div className="flex flex-wrap items-center gap-2">

          <div className="flex items-center p-1 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)] text-xs font-medium">
            {(['1D', '1W', '1M', '1Y'] as Timeframe[]).map((tf) => (
              <button
                key={tf}
                type="button"
                aria-pressed={timeframe === tf}
                onClick={() => setTimeframe(tf)}
                className={`tap px-2.5 py-1 rounded-lg transition cursor-pointer ${
                  timeframe === tf
                    ? 'bg-[var(--bg-surface-elevated)] text-[var(--primary)] font-semibold shadow-xs'
                    : 'text-[var(--text-tertiary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Active Target Banner on Chart */}
      {pairAlerts.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs">
          <div className="flex items-center gap-1.5 text-[var(--primary)] font-semibold shrink-0">
            <Bell className="w-3.5 h-3.5" />
            <span>Active Targets:</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {pairAlerts.map((alt) => (
              <span
                key={alt.id}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-app)] font-mono text-[11px] text-[var(--text-primary)]"
              >
                <span>{alt.condition === 'gte' ? '≥' : '≤'}</span>
                <span className="font-bold">{alt.targetPrice.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span>
                <span className="text-[var(--text-tertiary)]">{alt.tokenOutSymbol}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Chart Canvas */}
      <div className="h-64 w-full select-none pt-2">
        {status === 'loading' ? (
          <div className="h-full w-full rounded-xl bg-[var(--bg-subtle)] shimmer-wave" role="status" aria-label="Loading price history" />
        ) : status === 'empty' ? (
          <div className="h-full w-full rounded-xl bg-[var(--bg-subtle)] flex flex-col items-center justify-center gap-2 text-center px-4">
            <LineChart className="w-6 h-6 text-[var(--text-tertiary)]" />
            <p className="text-xs text-[var(--text-secondary)]">
              No price history is available for {currentTokenIn.symbol} / {currentTokenOut.symbol}.
            </p>
          </div>
        ) : (
        <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0}>
            <AreaChart
              data={chartData}
              onMouseMove={(e: any) => {
                if (e?.activePayload && e.activePayload.length) {
                  const payload = e.activePayload[0].payload;
                  setHoveredPoint((prev: any) => (prev?.timestamp === payload?.timestamp ? prev : payload));
                }
              }}
              onMouseLeave={() => setHoveredPoint(null)}
            >
              <defs>
                <linearGradient id="priceGradient" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <XAxis
                dataKey="timeLabel"
                stroke="var(--text-tertiary)"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                minTickGap={30}
              />
              <YAxis
                domain={['auto', 'auto']}
                orientation="right"
                stroke="var(--text-tertiary)"
                fontSize={11}
                tickLine={false}
                axisLine={false}
                tickFormatter={formatRate}
                width={64}
              />
              <Tooltip
                content={({ active, payload }) => {
                  if (active && payload && payload.length) {
                    const data = payload[0].payload;
                    return (
                      <div className="bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] p-2 rounded-lg shadow-lg text-xs">
                        <div className="text-[var(--text-tertiary)] font-mono">{data.timeLabel}</div>
                        <div className="font-semibold font-mono text-[var(--text-primary)] mt-0.5">
                          {data.price} {currentTokenOut.symbol}
                        </div>
                      </div>
                    );
                  }
                  return null;
                }}
              />
              {/* Target Price Reference Line */}
              {pairAlerts.map((alt) => (
                <ReferenceLine
                  key={alt.id}
                  y={alt.targetPrice}
                  stroke="var(--success)"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  label={{
                    value: `Target: ${alt.targetPrice}`,
                    fill: 'var(--success)',
                    fontSize: 11,
                    position: 'insideTopRight',
                  }}
                />
              ))}
              <Area
                type="monotone"
                dataKey="price"
                stroke="var(--primary)"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#priceGradient)"
              />
            </AreaChart>
        </ResponsiveContainer>
        )}
      </div>

      {status === 'ready' && (
        <div className="flex flex-wrap items-end justify-between gap-3 pt-3 border-t border-[var(--border-subtle)] text-xs">
          <div className="flex gap-8">
            <div>
              <span className="text-[var(--text-tertiary)]">{timeframe} high</span>
              <p className="font-semibold font-mono text-[var(--text-primary)] mt-0.5">{formatRate(high)}</p>
            </div>
            <div>
              <span className="text-[var(--text-tertiary)]">{timeframe} low</span>
              <p className="font-semibold font-mono text-[var(--text-primary)] mt-0.5">{formatRate(low)}</p>
            </div>
          </div>
          <span className="text-[11px] text-[var(--text-tertiary)]">Market history from DefiLlama</span>
        </div>
      )}
    </div>
  );
};

