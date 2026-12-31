import React, { useEffect, useState } from 'react';
import { AlertCircle, AlertTriangle, ArrowDown, Check, CheckCircle2, Clock, ExternalLink, Loader2, PlusCircle } from 'lucide-react';
import { formatRate, formatUsdValue } from '../../utils/format';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { TokenIcon } from '../common/TokenIcon';
import { useWallet } from '../../context/WalletContext';
import { useProtocol } from '../../context/ProtocolContext';
import { ROUTE_NAME, poolContractsName } from '../../config/brand';
import { getChainById } from '../../config/chains';
import { OnChainQuote, PriceMovedError, SwapOutcome, minimumOut, resolveToken, requireDeployment, uniswapV3Service } from '../../services/uniswapV3Service';
import { tokenByAddress } from '../../services/liquidityService';
import { displayUnits, formatUnits, isZeroAddress } from '../../utils/evm';

interface SwapReviewModalProps {
  quote: OnChainQuote;
  networkFeeText: string;
  onClose: () => void;
  onSwapCompleted: (hash: string) => void;
}

type Step = 'review' | 'checking' | 'approving' | 'confirming' | 'pending' | 'done' | 'waiting' | 'failed';

const IMPACT_WARNING = 3;
const IMPACT_CONFIRM = 10;

export const SwapReviewModal: React.FC<SwapReviewModalProps> = ({ quote: firstQuote, networkFeeText, onClose, onSwapCompleted }) => {
  const { address, sendTransaction, formatAddress, getWalletProvider, refreshBalances } = useWallet();
  const { settings, addTransaction } = useProtocol();

  // What is on screen is what gets traded. It only changes when the person accepts a new price.
  const [quote, setQuote] = useState(firstQuote);
  const [slippage] = useState(settings.slippageTolerance);
  const [step, setStep] = useState<Step>('review');
  const [priceMoved, setPriceMoved] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [outcome, setOutcome] = useState<SwapOutcome | null>(null);
  const [hash, setHash] = useState('');
  const [error, setError] = useState('');
  const [tokenAdded, setTokenAdded] = useState(false);
  const [routeNames, setRouteNames] = useState('');

  const { tokenIn, tokenOut, chainId } = quote;
  const chain = getChainById(chainId);
  const deployment = requireDeployment(chainId);
  const decimalsIn = resolveToken(deployment, tokenIn).decimals;
  const decimalsOut = resolveToken(deployment, tokenOut).decimals;
  const amountIn = displayUnits(quote.amountIn, decimalsIn);
  const amountOut = displayUnits(quote.amountOut, decimalsOut);
  const minOut = quote.kind === 'swap' ? minimumOut(quote.amountOut, slippage) : quote.amountOut;
  const rate = Number(formatUnits(quote.amountOut, decimalsOut)) / Number(formatUnits(quote.amountIn, decimalsIn));
  const impact = quote.priceImpact;
  const mustAccept = quote.kind === 'swap' && (impact === null || impact >= IMPACT_CONFIRM || slippage > 5);
  const verb = quote.kind === 'wrap' ? 'Wrap' : quote.kind === 'unwrap' ? 'Unwrap' : 'Swap';
  const explorer = (h: string) => `${chain.blockExplorerUrl}/tx/${h}`;
  const busy = step === 'checking' || step === 'approving' || step === 'confirming' || step === 'pending';

  useEffect(() => {
    let current = true;
    if (quote.kind !== 'swap') return;
    void (async () => {
      const middle = quote.route.path.slice(1, -1);
      const names = await Promise.all(middle.map((a) => tokenByAddress(chainId, a).then((t) => t?.symbol || formatAddress(a, 4), () => formatAddress(a, 4))));
      if (current) setRouteNames([tokenIn.symbol, ...names, tokenOut.symbol].join(' → '));
    })();
    return () => {
      current = false;
    };
  }, [quote]);

  const confirm = async () => {
    if (!address) return;
    setError('');
    setPriceMoved(false);
    let sent = '';
    try {
      const result = await uniswapV3Service.execute({
        quote,
        minOut,
        slippagePercent: slippage,
        deadlineMinutes: settings.deadlineMinutes,
        owner: address,
        send: sendTransaction,
        onStage: (stage, h) => {
          setStep(stage);
          if (!h) return;
          sent = h;
          setHash(h);
          addTransaction({
            hash: h,
            type: 'swap',
            title: `${verb} ${amountIn} ${tokenIn.symbol} for ${tokenOut.symbol}`,
            description: `Sent on ${chain.name}. Waiting for the network.`,
            status: 'pending',
            tokenIn: { symbol: tokenIn.symbol, amount: amountIn, icon: tokenIn.icon },
            tokenOut: { symbol: tokenOut.symbol, amount: amountOut, icon: tokenOut.icon },
            explorerUrl: explorer(h),
            gasCostUSD: 0,
            chainId,
            userAddress: address,
          });
        },
      });
      setOutcome(result);
      setStep(result.receipt ? 'done' : 'waiting');
      void refreshBalances(true, chainId);
      if (result.receipt) onSwapCompleted(result.hash);
    } catch (e: any) {
      if (e instanceof PriceMovedError) {
        setQuote(e.quote);
        setAccepted(false);
        setPriceMoved(true);
        setStep('review');
        return;
      }
      console.warn('Swap stopped:', e);
      setError(e?.message || 'The swap was not sent.');
      setHash(sent);
      setStep('failed');
    }
  };

  const addToWallet = async () => {
    try {
      const added = await getWalletProvider()?.request({
        method: 'wallet_watchAsset',
        params: { type: 'ERC20', options: { address: tokenOut.address, symbol: tokenOut.symbol, decimals: tokenOut.decimals } },
      });
      if (added) setTokenAdded(true);
    } catch {
      // Declined in the wallet.
    }
  };

  const titles: Record<Step, string> = {
    review: `Review ${verb.toLowerCase()}`,
    checking: 'Checking',
    approving: `Approve ${tokenIn.symbol}`,
    confirming: 'Confirm in your wallet',
    pending: 'Waiting for the network',
    waiting: 'Still waiting',
    done: 'Done',
    failed: 'Not completed',
  };
  const busyText: Partial<Record<Step, string>> = {
    checking: 'Checking your balance and the current price, and testing the transaction.',
    approving: `Your wallet will ask to let the swap contract use ${amountIn} ${tokenIn.symbol}. That is this amount only, not an unlimited approval.`,
    confirming: `You pay ${amountIn} ${tokenIn.symbol} and get at least ${displayUnits(minOut, decimalsOut)} ${tokenOut.symbol}.`,
    pending: `Sent on ${chain.name}. You can close this window, the swap goes on without it.`,
  };

  const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className="flex items-start justify-between gap-3">
      <span className="text-[var(--text-tertiary)] shrink-0">{label}</span>
      <span className="text-[var(--text-primary)] font-medium text-right tabular-nums break-words min-w-0">{children}</span>
    </div>
  );
  const TxLink = ({ value }: { value: string }) => (
    <a href={explorer(value)} target="_blank" rel="noopener noreferrer" className="text-[var(--primary)] hover:underline inline-flex items-center gap-1.5">
      {formatAddress(value, 6)} <ExternalLink className="w-3.5 h-3.5" />
    </a>
  );
  const Side = ({ label, amount, token, usd }: { label: string; amount: string; token: typeof tokenIn; usd: string }) => (
    <div className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)]">
      <div className="text-xs text-[var(--text-tertiary)] mb-1">{label}</div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xl font-bold text-[var(--text-primary)] tabular-nums break-all min-w-0">{amount}</span>
        <span className="flex items-center gap-2 shrink-0">
          <TokenIcon symbol={token.symbol} icon={token.icon} size="sm" />
          <span className="font-semibold text-sm text-[var(--text-primary)]">{token.symbol}</span>
        </span>
      </div>
      <div className="text-xs text-[var(--text-tertiary)] mt-1 tabular-nums">{usd}</div>
    </div>
  );

  return (
    <Modal isOpen onClose={onClose} title={titles[step]} maxWidth="md" showCloseButton={step !== 'confirming' && step !== 'approving'}>
      {step === 'review' && (
        <div className="space-y-4">
          {priceMoved && (
            <div role="alert" className="p-3 rounded-xl bg-[var(--warning)]/10 border border-[var(--warning)]/40 flex items-start gap-2 text-sm text-[var(--text-primary)]">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-[var(--warning)]" />
              <span>The price moved past your minimum, so nothing was swapped. This is the new price.</span>
            </div>
          )}
          <div className="space-y-2">
            <Side label="You pay" amount={amountIn} token={tokenIn} usd={formatUsdValue(Number(formatUnits(quote.amountIn, decimalsIn)), tokenIn.priceUSD)} />
            <div className="flex justify-center -my-4 relative z-10">
              <div className="w-7 h-7 rounded-full bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] flex items-center justify-center">
                <ArrowDown className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              </div>
            </div>
            <Side label={quote.kind === 'swap' ? 'You receive, estimated' : 'You receive'} amount={amountOut} token={tokenOut} usd={formatUsdValue(Number(formatUnits(quote.amountOut, decimalsOut)), tokenOut.priceUSD)} />
          </div>

          <div className="bg-[var(--bg-subtle)] border border-[var(--border-app)] rounded-xl p-3 space-y-2 text-xs">
            <Row label="Rate">1 {tokenIn.symbol} = {formatRate(rate)} {tokenOut.symbol}</Row>
            {quote.kind === 'swap' && (
              <>
                <Row label="You receive at least">{displayUnits(minOut, decimalsOut)} {tokenOut.symbol}</Row>
                <Row label="Price impact">
                  <span className={impact !== null && impact >= IMPACT_WARNING ? 'text-[var(--error)]' : ''}>
                    {impact === null ? 'Unknown' : impact < 0.01 ? 'Under 0.01%' : `${impact.toFixed(2)}%`}
                  </span>
                </Row>
                <Row label={ROUTE_NAME}>{routeNames || `${tokenIn.symbol} → ${tokenOut.symbol}`}</Row>
                <Row label="Pool fee">{quote.route.fees.map((f) => `${f / 10_000}%`).join(' + ')}</Row>
              </>
            )}
            <Row label="Network fee">about {networkFeeText}</Row>
            <Row label="Network">{chain.name}</Row>
            <Row label={quote.kind === 'swap' ? 'Pool contracts' : 'Through'}>{quote.kind === 'swap' ? poolContractsName(chain.id) : `${deployment.chainName} wrapped coin, 1 to 1`}</Row>
          </div>

          {mustAccept && (
            <label className="flex items-start gap-3 p-3 rounded-xl bg-[var(--error-subtle)] border border-[var(--error)]/40 text-sm text-[var(--text-primary)] cursor-pointer">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-0.5 w-4 h-4 shrink-0" />
              <span>
                {impact === null
                  ? 'The price impact could not be read, so this price may be poor. I want to continue.'
                  : impact >= IMPACT_CONFIRM
                    ? `This swap loses about ${impact.toFixed(1)}% because the pool is small. I want to continue.`
                    : `My slippage limit is ${slippage}%, so I may get much less than shown. I want to continue.`}
              </span>
            </label>
          )}

          <Button variant="primary" size="lg" fullWidth disabled={mustAccept && !accepted} onClick={confirm}>
            {priceMoved ? `${verb} at the new price` : `Confirm ${verb.toLowerCase()}`}
          </Button>
        </div>
      )}

      {busy && (
        <div className="py-8 text-center space-y-4" aria-live="polite">
          <Loader2 className="w-10 h-10 mx-auto animate-spin text-[var(--primary)]" />
          <p className="text-sm text-[var(--text-secondary)] max-w-xs mx-auto">{busyText[step]}</p>
          {hash && step === 'pending' && <div className="text-xs"><TxLink value={hash} /></div>}
        </div>
      )}

      {step === 'waiting' && (
        <div className="py-6 text-center space-y-4">
          <Clock className="w-12 h-12 mx-auto text-[var(--warning)]" />
          <p className="text-sm text-[var(--text-secondary)] max-w-xs mx-auto">
            The network has not confirmed this yet. It can still go through, so do not send it again. Your history updates by itself.
          </p>
          <div className="text-sm"><TxLink value={hash} /></div>
          <Button variant="primary" size="md" fullWidth onClick={onClose}>Close</Button>
        </div>
      )}

      {step === 'done' && outcome && (
        <div className="py-4 space-y-4">
          <div className="text-center space-y-3">
            <CheckCircle2 className="w-12 h-12 mx-auto text-[var(--success)]" />
            <p className="text-sm text-[var(--text-secondary)]">
              {outcome.received !== null ? (
                <>You received <span className="font-semibold text-[var(--text-primary)] tabular-nums">{displayUnits(outcome.received, decimalsOut)} {tokenOut.symbol}</span></>
              ) : (
                <>Confirmed. Check the explorer for the exact amount of {tokenOut.symbol}.</>
              )}
            </p>
          </div>
          <div className="bg-[var(--bg-subtle)] border border-[var(--border-app)] rounded-xl p-3.5 space-y-2 text-xs">
            <Row label="You paid">{amountIn} {tokenIn.symbol}</Row>
            {outcome.networkFee > 0n && <Row label="Network fee paid">{displayUnits(outcome.networkFee, 18)} {chain.nativeCurrency.symbol}</Row>}
            <Row label="Block">{Number(BigInt(outcome.receipt.blockNumber)).toLocaleString()}</Row>
            <Row label="Transaction"><TxLink value={outcome.hash} /></Row>
          </div>
          {!isZeroAddress(tokenOut.address) && (
            <Button variant="secondary" size="md" fullWidth onClick={addToWallet} leftIcon={tokenAdded ? <Check className="w-4 h-4" /> : <PlusCircle className="w-4 h-4" />}>
              {tokenAdded ? `${tokenOut.symbol} is in your wallet` : `Show ${tokenOut.symbol} in my wallet`}
            </Button>
          )}
          <Button variant="primary" size="md" fullWidth onClick={onClose}>Close</Button>
        </div>
      )}

      {step === 'failed' && (
        <div className="py-6 text-center space-y-4">
          <AlertCircle className="w-12 h-12 mx-auto text-[var(--error)]" />
          <p role="alert" className="text-sm text-[var(--text-secondary)] max-w-sm mx-auto break-words">{error}</p>
          {hash && <div className="text-sm"><TxLink value={hash} /></div>}
          <div className="space-y-2">
            <Button variant="primary" size="md" fullWidth onClick={() => setStep('review')}>Back to review</Button>
            <Button variant="secondary" size="md" fullWidth onClick={onClose}>Close</Button>
          </div>
        </div>
      )}
    </Modal>
  );
};
