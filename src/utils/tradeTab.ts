export type TradeTab = 'swap' | 'send' | 'bridge';

/**
 * The Trade page loads on demand, so a "saydex_trade_tab" event can fire before it is listening.
 * This module is part of the first load and keeps the last request until the page picks it up.
 */
let pending: TradeTab | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('saydex_trade_tab', (e) => {
    pending = (e as CustomEvent<TradeTab>).detail;
  });
}

export function takePendingTradeTab(): TradeTab | null {
  const tab = pending;
  pending = null;
  return tab;
}

/** The network the Bridge tab should send to when it opens next. Used once. */
let bridgeTarget: number | null = null;
export const setBridgeTarget = (chainId: number) => {
  bridgeTarget = chainId;
};
export function takeBridgeTarget(): number | null {
  const id = bridgeTarget;
  bridgeTarget = null;
  return id;
}
