import { useEffect, useRef, useState } from 'react';
import { Token } from '../types';
import { isZeroAddress, parseUnits } from '../utils/evm';
import { NATIVE, PREVIEW_USER, QuoteRequest, RelayChain, RelayQuote, assertQuoteMatches, getRelayChains, getRelayQuote } from '../services/relayService';

export interface RelaySwapQuote {
  data: RelayQuote;
  request: QuoteRequest;
  chain: RelayChain;
}

/** Every quote counts towards a limit the whole site shares, so these are the same as on the Bridge tab. */
const TYPING_MS = 600;
const QUOTE_LIFE = 30_000;
const MAX_REFRESHES = 10;
/** How long a swap waits for Relay before going on with Uniswap's price. A later answer still counts. */
const PATIENCE_MS = 6000;

/**
 * Relay's price for a swap inside one network, next to Uniswap's. It is an extra: when Relay does not serve the
 * network or does not answer, there is simply no quote and the swap goes through Uniswap.
 */
export function useRelaySwapQuote(params: {
  enabled: boolean;
  paused: boolean;
  tokenIn: Token;
  tokenOut: Token;
  amountText: string;
  user?: string;
  slippagePercent: number;
}): { quote: RelaySwapQuote | null; isLoading: boolean } {
  const { enabled, paused, tokenIn, tokenOut, amountText, slippagePercent } = params;
  const user = params.user || PREVIEW_USER;
  const slippageBps = Math.min(5000, Math.max(1, Math.round(slippagePercent * 100)));
  const key = enabled ? [user, tokenIn.chainId, tokenIn.address, tokenOut.chainId, tokenOut.address, amountText, slippageBps].join('|') : '';
  const [state, setState] = useState<{ key: string; quote: RelaySwapQuote | null } | null>(null);
  const refreshes = useRef(0);

  useEffect(() => {
    refreshes.current = 0;
  }, [key]);

  useEffect(() => {
    if (!key || paused) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      let quote: RelaySwapQuote | null = null;
      try {
        const chain = (await getRelayChains()).find((c) => c.id === tokenIn.chainId && c.kind === 'evm');
        if (chain && tokenOut.chainId === chain.id) {
          const side = (t: Token) =>
            isZeroAddress(t.address)
              ? { ...chain.native, address: NATIVE }
              : { chainId: t.chainId, address: t.address, symbol: t.symbol, name: t.name, decimals: t.decimals, icon: t.icon, verified: t.isVerified };
          const from = side(tokenIn);
          const amount = parseUnits(amountText, from.decimals);
          if (amount) {
            const request: QuoteRequest = { user, recipient: user, from, to: side(tokenOut), amount, slippageBps };
            const data = await getRelayQuote(request, controller.signal);
            assertQuoteMatches(data, request, chain, chain);
            quote = { data, request, chain };
          }
        }
      } catch (e) {
        if (!controller.signal.aborted) console.warn('No Relay price for this swap:', e);
      }
      if (controller.signal.aborted) return;
      // An answer that failed is not asked for again until something changes.
      setState({ key, quote });
      if (quote) timer = setTimeout(again, QUOTE_LIFE);
    };
    const again = () => {
      if (document.hidden) {
        timer = setTimeout(again, 5000);
      } else if (refreshes.current < MAX_REFRESHES) {
        refreshes.current++;
        void load();
      } else {
        // Too old to trade on. Uniswap's price goes on being refreshed.
        setState({ key, quote: null });
      }
    };
    timer = setTimeout(load, TYPING_MS);
    const patience = setTimeout(() => setState((s) => (s?.key === key ? s : { key, quote: null })), PATIENCE_MS);
    return () => {
      clearTimeout(patience);
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, paused]);

  const current = key && state?.key === key ? state : null;
  return { quote: current?.quote ?? null, isLoading: Boolean(key) && !current && !paused };
}
