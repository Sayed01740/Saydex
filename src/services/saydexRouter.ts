import { ROUTER_TARGETS, SAYDEX_ROUTERS } from '../config/saydexRouter';
import { addressWord, bytesTail, encodeApprove, word } from '../utils/evm';
import { NATIVE, QuoteRequest, RelayQuote, RelayStep } from './relayService';

const TRADE_NATIVE = '0x9c014636'; // tradeNative(address,bytes)
const TRADE_TOKEN = '0x3a3c7c1f'; // tradeToken(address,uint256,address,bytes)

/**
 * The same quote, sent through Saydex's contract. Give it a quote that `assertQuoteMatches` has passed.
 * Null when the contract cannot carry it, for example wrapping ETH or a Relay contract it does not know.
 */
export function throughSaydexRouter(quote: RelayQuote, q: QuoteRequest): RelayQuote | null {
  const chainId = q.from.chainId;
  const router = SAYDEX_ROUTERS[chainId];
  const deposit = quote.steps.find((s) => s.id !== 'approve' && s.status !== 'complete');
  if (!router || !deposit?.data.data || !ROUTER_TARGETS[chainId]?.includes(deposit.data.to.toLowerCase())) return null;

  const { to, data, from } = deposit.data;
  const step = (id: string, target: string, body: string, value: string): RelayStep => ({
    id,
    kind: 'transaction',
    status: 'incomplete',
    data: { from, to: target, data: body, value, chainId },
  });
  const steps =
    q.from.address === NATIVE
      ? [step(deposit.id, router, TRADE_NATIVE + addressWord(to) + word(64) + bytesTail(data), q.amount.toString())]
      : [
          step('approve', q.from.address, encodeApprove(router, q.amount), '0'),
          step(deposit.id, router, TRADE_TOKEN + addressWord(q.from.address) + word(q.amount) + addressWord(to) + word(128) + bytesTail(data), '0'),
        ];
  return { ...quote, steps, throughRouter: true };
}
