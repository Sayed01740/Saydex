/** $1.85B / $12.4M / $980.0K / $12.50, or a dash when there is no figure. */
export function formatCompactUSD(value?: number | null): string {
  if (!value || !Number.isFinite(value)) return '—';
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(1)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(2)}`;
}

/** Three significant digits without scientific notation: 0.000655, not 6.55e-4. */
function formatSmall(value: number): string {
  return value.toLocaleString(undefined, { maximumSignificantDigits: 3 });
}

/** A token amount or exchange rate, without a currency sign. */
export function formatRate(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  return value < 0.01 ? formatSmall(value) : value.toLocaleString(undefined, { maximumFractionDigits: 4 });
}

/** Keeps small prices readable without padding large ones. */
export function formatTokenPrice(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return '—';
  if (value < 0.01) return `$${formatSmall(value)}`;
  return `$${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: value < 1 ? 4 : 2,
  })}`;
}

export function formatPercent(value: number): string {
  if (!Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(2));
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(2)}%`;
}

/** "≈ $12.50" for an amount of a token, or a plain note when the token has no market price. */
export function formatUsdValue(amount: number, priceUSD?: number): string {
  if (!priceUSD || priceUSD <= 0) return 'No market price';
  const usd = (amount || 0) * priceUSD;
  return `≈ $${usd.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Units of tokenOut per tokenIn, or 0 when either side has no market price. */
export function marketRate(tokenIn?: { priceUSD?: number }, tokenOut?: { priceUSD?: number }): number {
  const pIn = tokenIn?.priceUSD || 0;
  const pOut = tokenOut?.priceUSD || 0;
  return pIn > 0 && pOut > 0 ? pIn / pOut : 0;
}
