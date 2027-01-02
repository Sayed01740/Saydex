import React, { useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { RelaySwapQuote } from '../../hooks/useRelaySwapQuote';
import { SAYDEX_ROUTERS } from '../../config/saydexRouter';
import { throughSaydexRouter } from '../../services/saydexRouter';
import { displayUnits, fromUnits } from '../../services/relayService';
import { PriceMovedError, startTrade } from '../../services/relayTrades';
import { formatRate } from '../../utils/format';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';

interface RelaySwapReviewProps {
  quote: RelaySwapQuote;
  networkFeeText: string;
  onClose: () => void;
  onSent: () => void;
  onError: (message: string) => void;
}

/** From this loss on, in percent and with all fees included, the person has to agree to it first. */
const IMPACT_CONFIRM = 5;

export const RelaySwapReview: React.FC<RelaySwapReviewProps> = ({ quote, networkFeeText, onClose, onSent, onError }) => {
  const { getWalletProvider } = useWallet();
  const [accepted, setAccepted] = useState(false);
  const { data, request, chain } = quote;
  const { from, to, amount } = request;
  const out = data.details.currencyOut;
  const amountIn = displayUnits(amount, from.decimals);
  const amountOut = displayUnits(BigInt(out.amount), to.decimals);
  const rate = Number(fromUnits(BigInt(out.amount), to.decimals)) / Number(fromUnits(amount, from.decimals));
  const percent = data.details.totalImpact?.percent;
  const loss = percent === null || percent === undefined ? null : Math.max(0, -Number(percent));
  const slippage = (request.slippageBps || 0) / 100;
  const mustAccept = loss === null || loss >= IMPACT_CONFIRM || slippage > 5;

  const confirm = async () => {
    const provider = getWalletProvider();
    if (!provider) {
      onError('Your wallet extension was not found. Unlock it and reconnect.');
      return;
    }
    const work = startTrade(provider, request, BigInt(out.minimumAmount), {
      in: { symbol: from.symbol, amount: amountIn, icon: from.icon },
      out: { symbol: to.symbol, amount: amountOut, icon: to.icon },
    });
    // From here on the progress card above the form shows each step.
    onClose();
    try {
      await work;
      onSent();
    } catch (error: any) {
      // Uniswap may be the better one by now, so the form compares both again.
      if (error instanceof PriceMovedError) onError('The price moved past your minimum, so nothing was swapped. Check the new price.');
      else onError(error?.message || 'The swap could not be sent.');
    }
  };

  const rows: [string, React.ReactNode][] = [
    ['Rate', `1 ${from.symbol} = ${formatRate(rate)} ${to.symbol}`],
    ['You receive at least', `${displayUnits(BigInt(out.minimumAmount), to.decimals)} ${to.symbol}`],
    ['Cost with all fees', loss === null ? 'Unknown' : loss < 0.01 ? 'Under 0.01%' : `${loss.toFixed(2)}%`],
    ['Slippage limit', `${slippage}%`],
    ['Network fee', `about ${networkFeeText}`],
    ['Network', chain.name],
    ['Through', throughSaydexRouter(data, request) ? <a href={`${chain.explorerUrl}/address/${SAYDEX_ROUTERS[chain.id]}`} target="_blank" rel="noopener noreferrer" className="underline">SaydexRouter and Relay</a> : 'Relay'],
  ];

  return (
    <Modal isOpen onClose={onClose} title="Review swap" maxWidth="md">
      <div className="space-y-4">
        {[
          ['You pay', `${amountIn} ${from.symbol}`],
          ['You receive, estimated', `${amountOut} ${to.symbol}`],
        ].map(([label, value]) => (
          <div key={label} className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)]">
            <div className="text-xs text-[var(--text-tertiary)] mb-1">{label}</div>
            <div className="text-xl font-bold text-[var(--text-primary)] tabular-nums break-all">{value}</div>
          </div>
        ))}
        <div className="bg-[var(--bg-subtle)] border border-[var(--border-app)] rounded-xl p-3 space-y-2 text-xs">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-start justify-between gap-3">
              <span className="text-[var(--text-tertiary)] shrink-0">{label}</span>
              <span className="text-[var(--text-primary)] font-medium text-right tabular-nums break-words min-w-0">{value}</span>
            </div>
          ))}
        </div>
        {mustAccept && (
          <label className="flex items-start gap-3 p-3 rounded-xl bg-[var(--error-subtle)] border border-[var(--error)]/40 text-sm text-[var(--text-primary)] cursor-pointer">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0" />
            <span>
              {loss === null
                ? 'The cost of this swap could not be read, so this price may be poor. I want to continue.'
                : loss >= IMPACT_CONFIRM
                  ? `This swap loses about ${loss.toFixed(1)}% of its value, fees included. I want to continue.`
                  : `My slippage limit is ${slippage}%, so I may get much less than shown. I want to continue.`}
            </span>
          </label>
        )}
        <Button variant="primary" size="lg" fullWidth disabled={mustAccept && !accepted} onClick={confirm}>
          Confirm swap
        </Button>
      </div>
    </Modal>
  );
};
