/** What one provider offers, in comparable terms. */
export interface SwapOffer {
  /** The amount received, in whole tokens. */
  out: number;
  /** The network fee in dollars. */
  gasUsd: number;
}

/**
 * Relay has to be this much better. Uniswap's price comes straight from the network, while Relay's is
 * worked out on its servers and can come out slightly lower.
 */
const MARGIN = 0.0005;

/**
 * Picks the offer that leaves the most once the network fee is paid. Without a dollar price of the token
 * received, the fees cannot be weighed, so the amounts alone decide.
 */
export function pickOffer(uniswap: SwapOffer | null, relay: SwapOffer | null, outPriceUsd: number) {
  const net = (offer: SwapOffer | null) => (offer ? offer.out - (outPriceUsd > 0 ? offer.gasUsd / outPriceUsd : 0) : null);
  const uniswapNet = net(uniswap);
  const relayNet = net(relay);
  const best: 'uniswap' | 'relay' | null =
    relayNet === null || relay!.out <= 0
      ? (uniswap ? 'uniswap' : null)
      : uniswapNet === null || relayNet > uniswapNet + uniswap!.out * MARGIN
        ? 'relay'
        : 'uniswap';
  return { best, uniswapNet, relayNet };
}
