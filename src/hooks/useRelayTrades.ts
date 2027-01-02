import { useEffect, useSyncExternalStore } from 'react';
import { useProtocol } from '../context/ProtocolContext';
import { useWallet } from '../context/WalletContext';
import { getTrades, needsWallet, resumeTrades, setTradeSettledHandler, subscribeTrades } from '../services/relayTrades';

/** The trades sent through Relay. Follows them until they settle and writes each result into the history. */
export function useRelayTrades() {
  const { addTransaction } = useProtocol();
  const { refreshBalances } = useWallet();
  const trades = useSyncExternalStore(subscribeTrades, getTrades);
  useEffect(() => {
    setTradeSettledHandler((trade, chain) => {
      const ok = trade.stage === 'success';
      addTransaction({
        hash: trade.hash || trade.destinationHash || trade.requestId || '',
        type: trade.originChainId === trade.destinationChainId ? 'swap' : 'bridge',
        title: ok
          ? `Received ${trade.out.amount} ${trade.out.symbol}`
          : trade.stage === 'refunded'
            ? `Refunded ${trade.in.symbol}`
            : `Transfer of ${trade.in.symbol} failed`,
        description: `${trade.in.amount} ${trade.in.symbol} to ${trade.out.symbol} through Relay`,
        status: ok ? 'confirmed' : 'failed',
        tokenIn: trade.in,
        tokenOut: trade.out,
        explorerUrl: trade.hash && chain?.explorerUrl ? `${chain.explorerUrl}/tx/${trade.hash}` : `https://relay.link/transaction/${trade.requestId}`,
        gasCostUSD: 0,
        chainId: trade.originChainId,
        userAddress: trade.user,
      });
      void refreshBalances(true);
    });
    resumeTrades();
  });
  return { trades, busy: trades.some(needsWallet) };
}
