import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, ExternalLink, Info, Loader2 } from 'lucide-react';
import { FeeTier, LiquidityPool, Token } from '../../types';
import { useWallet } from '../../context/WalletContext';
import { useProtocol } from '../../context/ProtocolContext';
import { useExactBalance } from '../../hooks/useExactBalance';
import { poolContractsName } from '../../config/brand';
import { useNetworkFee } from '../../hooks/useNetworkFee';
import { PoolState, liquidityService } from '../../services/liquidityService';
import { FEE_TIERS, poolService } from '../../services/poolService';
import { requireDeployment, resolveToken } from '../../services/uniswapV3Service';
import { SendTransaction, displayUnits, formatUnits, isZeroAddress, parseUnits, sameAddress, sameToken } from '../../utils/evm';
import {
  MAX_SQRT,
  MAX_TICK,
  MIN_SQRT,
  TICK_SPACING,
  amountsForLiquidity,
  liquidityForAmounts,
  priceFromSqrt,
  sqrtFromInversePrice,
  sqrtFromPrice,
  sqrtRatioAtTick,
  tickAtSqrtRatio,
} from '../../utils/v3Math';
import { formatRate, marketRate } from '../../utils/format';
import { poolLink } from '../../utils/poolLink';
import { publishPool } from '../../services/publicPools';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { TokenIcon } from '../common/TokenIcon';
import { TokenSelectorModal, WalletModal } from '../common/lazyModals';

interface AddLiquidityModalProps {
  isOpen: boolean;
  onClose: () => void;
  pool?: LiquidityPool;
}

type RangeMode = 'full' | 'wide' | 'near' | 'single' | 'custom';
type Stage = 'form' | 'checking' | 'approving' | 'confirming' | 'pending' | 'done' | 'waiting';

const FEES: { fee: FeeTier; text: string }[] = [
  { fee: 100, text: 'Same-value pairs' },
  { fee: 500, text: 'Large pairs' },
  { fee: 3000, text: 'Most pairs' },
  { fee: 10000, text: 'New tokens' },
];
const DECIMAL = /^\d*\.?\d*$/;
/** A price as plain digits for an input, without an exponent. */
const priceText = (value: number) =>
  Number.isFinite(value) && value > 0 ? value.toLocaleString('en-US', { useGrouping: false, maximumSignificantDigits: 8, maximumFractionDigits: 18 } as any) : '';

export const AddLiquidityModal: React.FC<AddLiquidityModalProps> = ({ isOpen, onClose, pool: preset }) => {
  const { address, isConnected, isReadOnly, selectedChain, sendTransaction, refreshBalances } = useWallet();
  const { tokens, settings, addTransaction, addToast, refreshPools, refreshPositions } = useProtocol();
  // The network is fixed while this window is open.
  const [chainId] = useState(selectedChain.id);
  const deployment = requireDeployment(chainId);

  // The wrapped coin in an existing pool is offered as the plain coin, which is what people hold.
  const [[tokenA, tokenB], setPair] = useState<[Token | null, Token | null]>(() => {
    const listed = tokens.filter((t) => t.chainId === chainId);
    const coin = listed.find((t) => isZeroAddress(t.address)) || listed.find((t) => sameAddress(t.address, deployment.nativeErc20 || 'none')) || null;
    if (!preset) return [null, coin];
    const plain = (t: Token) => (!deployment.nativeErc20 && sameAddress(t.address, deployment.wethAddress) && coin ? coin : t);
    return [plain(preset.token0), plain(preset.token1)];
  });
  const [fee, setFee] = useState<FeeTier>(preset?.feeTier || 3000);
  const [openFees, setOpenFees] = useState<FeeTier[]>(FEE_TIERS);
  useEffect(() => {
    let current = true;
    // When this cannot be read all four stay on offer: the deposit is tested before it is sent anyway.
    poolService.feeTiers(chainId).then((fees) => current && setOpenFees(fees), () => undefined);
    return () => {
      current = false;
    };
  }, [chainId]);
  const [selecting, setSelecting] = useState<'a' | 'b' | null>(null);
  const [isWalletOpen, setIsWalletOpen] = useState(false);
  const [startPrice, setStartPrice] = useState('');
  const [mode, setMode] = useState<RangeMode>('full');
  const [customMin, setCustomMin] = useState('');
  const [customMax, setCustomMax] = useState('');
  const [typed, setTyped] = useState<{ side: 'a' | 'b'; text: string }>({ side: 'a', text: '' });
  const [stage, setStage] = useState<Stage>('form');
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ hash: string; tokenId: string | null; pool: string | null } | null>(null);
  const [copied, setCopied] = useState(false);

  const a = tokenA && resolveToken(deployment, tokenA);
  const b = tokenB && resolveToken(deployment, tokenB);
  const pairOk = Boolean(a && b && !sameAddress(a.address, b.address));
  const aIsFirst = pairOk && a!.address.toLowerCase() < b!.address.toLowerCase();

  // ---- The pool as it is on the network
  const poolKey = pairOk ? `${a!.address}|${b!.address}|${fee}`.toLowerCase() : '';
  const [poolState, setPoolState] = useState<{ key: string; state: PoolState | null; failed?: boolean } | null>(null);
  const known = poolState?.key === poolKey ? poolState : null;
  useEffect(() => {
    if (!poolKey) return;
    let current = true;
    const load = () =>
      liquidityService.readPool(chainId, a!.address, b!.address, fee).then(
        (state) => current && setPoolState({ key: poolKey, state }),
        () => current && setPoolState((prev) => (prev?.key === poolKey && prev.state ? prev : { key: poolKey, state: null, failed: true }))
      );
    void load();
    const timer = setInterval(() => !document.hidden && stage === 'form' && void load(), 12_000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [poolKey, stage]);
  const isNew = Boolean(known?.state && !known.state.address);

  // ---- Prices are always shown as "B for 1 A". The contract wants second token for first token, so flip when needed.
  const toSqrt = (text: string): bigint | null => {
    const scaled = parseUnits(text, 18);
    if (!scaled || !a || !b) return null;
    const root = aIsFirst ? sqrtFromPrice(scaled, a.decimals, b.decimals) : sqrtFromInversePrice(scaled, b.decimals, a.decimals);
    return root > MIN_SQRT && root < MAX_SQRT ? root : null;
  };
  const toPrice = (sqrt: bigint) => {
    if (!a || !b) return 0;
    const price = aIsFirst ? priceFromSqrt(sqrt, a.decimals, b.decimals) : 1 / priceFromSqrt(sqrt, b.decimals, a.decimals);
    return price;
  };

  const sqrtPrice = !pairOk || !known?.state ? null : isNew ? toSqrt(startPrice) : known.state.sqrtPrice;
  const price = sqrtPrice ? toPrice(sqrtPrice) : 0;
  const market = !selectedChain.testnet && tokenA?.isVerified && tokenB?.isVerified ? marketRate(tokenA, tokenB) : 0;
  const offMarket = market > 0 && price > 0 ? Math.abs(price / market - 1) * 100 : 0;

  const range = useMemo((): { lower: number; upper: number } | string | null => {
    if (!sqrtPrice || !a || !b) return null;
    const spacing = TICK_SPACING[fee];
    const lowest = -Math.floor(MAX_TICK / spacing) * spacing;
    const highest = -lowest;
    const tick = tickAtSqrtRatio(sqrtPrice);
    if (mode === 'full') return { lower: lowest, upper: highest };
    if (mode === 'single') {
      // Only token A goes in: the range starts at today's price and covers every higher price of A.
      return aIsFirst
        ? { lower: (Math.floor(tick / spacing) + 1) * spacing, upper: highest }
        : { lower: lowest, upper: Math.floor(tick / spacing) * spacing };
    }
    const spread = mode === 'near' ? 1.1 : 1.5;
    const low = mode === 'custom' ? toSqrt(customMin) : toSqrt(priceText(price / spread));
    const high = mode === 'custom' ? toSqrt(customMax) : toSqrt(priceText(price * spread));
    if (!low || !high) return 'Enter a lowest and a highest price.';
    const [from, to] = [low, high].sort((x, y) => (x < y ? -1 : 1)).map(tickAtSqrtRatio);
    const lower = Math.max(lowest, Math.floor(from / spacing) * spacing);
    const upper = Math.min(highest, Math.ceil(to / spacing) * spacing);
    if (mode === 'custom' && parseFloat(customMin) >= parseFloat(customMax)) return 'The lowest price must be below the highest.';
    return lower < upper ? { lower, upper } : 'This range is too narrow for the chosen fee.';
  }, [sqrtPrice, poolKey, fee, mode, customMin, customMax]);

  // ---- Amounts. One side is typed, the other follows from the price and range.
  const amounts = useMemo(() => {
    if (!sqrtPrice || !range || typeof range === 'string' || !a || !b) return null;
    const [low, high] = [sqrtRatioAtTick(range.lower), sqrtRatioAtTick(range.upper)];
    const needs0 = sqrtPrice < high;
    const needs1 = sqrtPrice > low;
    const [needsA, needsB] = aIsFirst ? [needs0, needs1] : [needs1, needs0];
    const side = typed.side === 'a' ? (needsA ? 'a' : 'b') : needsB ? 'b' : 'a';
    const raw = side === typed.side ? parseUnits(typed.text, side === 'a' ? a.decimals : b.decimals) : null;
    if (!raw) return { needsA, needsB, a: 0n, b: 0n };
    const typedIs0 = (side === 'a') === aIsFirst;
    const liquidity = liquidityForAmounts(sqrtPrice, low, high, typedIs0 ? raw : null, typedIs0 ? null : raw);
    const both = amountsForLiquidity(sqrtPrice, low, high, liquidity, true);
    const [autoA, autoB] = aIsFirst ? [both.amount0, both.amount1] : [both.amount1, both.amount0];
    return { needsA, needsB, a: side === 'a' ? raw : needsA ? autoA : 0n, b: side === 'b' ? raw : needsB ? autoB : 0n };
  }, [sqrtPrice, range, typed, poolKey]);

  const balanceA = useExactBalance(chainId, isConnected && tokenA ? tokenA : undefined, address);
  const balanceB = useExactBalance(chainId, isConnected && tokenB ? tokenB : undefined, address);
  const shortA = amounts && balanceA.balance !== null && amounts.a > balanceA.balance;
  const shortB = amounts && balanceB.balance !== null && amounts.b > balanceB.balance;
  const networkFee = useNetworkFee(chainId, isNew ? 5_000_000 : 450_000);

  const fieldText = (side: 'a' | 'b') => {
    if (typed.side === side) return typed.text;
    const value = amounts?.[side];
    return value ? formatUnits(value, (side === 'a' ? a : b)!.decimals) : '';
  };

  const choose = (token: Token) => {
    if (token.chainId !== chainId) {
      addToast({ type: 'info', title: `Choose a token on ${selectedChain.name}`, description: 'Both tokens of a pool live on the same network.' });
      return;
    }
    setPair(([x, y]) => (selecting === 'a' ? [token, sameToken(token, y) ? x : y] : [sameToken(token, x) ? y : x, token]));
    setStartPrice('');
    setTyped({ side: 'a', text: '' });
  };

  const stageRef = useRef<Stage>('form');
  const handleDeposit = async () => {
    if (!address || !tokenA || !tokenB || !sqrtPrice || !amounts || !range || typeof range === 'string') return;
    setError('');
    const pairName = `${tokenA.symbol} / ${tokenB.symbol}`;
    const send: SendTransaction = async (tx) => {
      const sent = await sendTransaction(tx);
      if (stageRef.current === 'confirming') {
        if (isNew) publishPool(chainId, sent.hash);
        addTransaction({
          hash: sent.hash,
          type: 'add_liquidity',
          title: `${isNew ? 'Create pool' : 'Add liquidity'}: ${pairName}`,
          description: `Sent on ${selectedChain.name}. Waiting for the network.`,
          status: 'pending',
          explorerUrl: `${selectedChain.blockExplorerUrl}/tx/${sent.hash}`,
          gasCostUSD: networkFee.gasCostUSD,
          chainId,
          userAddress: address,
        });
      }
      return sent;
    };
    try {
      const done = await liquidityService.openPosition({
        chainId,
        owner: address,
        tokenA,
        tokenB,
        fee,
        sqrtPrice,
        createPool: isNew,
        tickLower: range.lower,
        tickUpper: range.upper,
        amountA: amounts.a,
        amountB: amounts.b,
        slippagePercent: settings.slippageTolerance,
        deadlineMinutes: settings.deadlineMinutes,
        send,
        onStage: (next) => {
          stageRef.current = next;
          setStage(next);
        },
      });
      // A new pool has an address only once the network has confirmed it.
      const pool = done.receipt
        ? await liquidityService.readPool(chainId, a!.address, b!.address, fee).then((state) => state.address, () => null)
        : null;
      if (isNew && pool) poolService.savePool(chainId, pool);
      setResult({ hash: done.hash, tokenId: done.tokenId, pool });
      setStage(done.receipt ? 'done' : 'waiting');
      void refreshBalances(true, chainId);
      void refreshPositions();
      void refreshPools();
    } catch (e: any) {
      setError(e?.message || 'The deposit was not sent.');
      setStage('form');
    }
  };

  const unlisted = [tokenA, tokenB].filter((t): t is Token => Boolean(t && !t.isVerified));
  const problem = !tokenA || !tokenB
    ? 'Choose both tokens'
    : !pairOk
      ? 'Choose two different tokens'
      : !known
        ? 'Reading the pool'
        : known.failed
          ? 'The network did not answer'
          : !sqrtPrice
            ? 'Set a starting price'
            : typeof range === 'string'
              ? range
              : !amounts || (amounts.a === 0n && amounts.b === 0n)
                ? 'Enter an amount'
                : shortA
                  ? `Not enough ${tokenA.symbol}`
                  : shortB
                    ? `Not enough ${tokenB.symbol}`
                    : '';

  const rangeText = (tick: number) => {
    const spacing = TICK_SPACING[fee];
    if (Math.abs(tick) >= Math.floor(MAX_TICK / spacing) * spacing) return null;
    return toPrice(sqrtRatioAtTick(tick));
  };
  let lowText = '0';
  let highText = 'no limit';
  if (range && typeof range !== 'string') {
    const ends = aIsFirst ? [range.lower, range.upper] : [range.upper, range.lower];
    const [low, high] = ends.map(rangeText);
    lowText = low === null ? '0' : formatRate(low);
    highText = high === null ? 'no limit' : formatRate(high);
  }

  const inputClass =
    'tap w-full min-w-0 px-3 py-2.5 rounded-xl bg-[var(--bg-surface-elevated)] border border-[var(--border-app)] focus:border-[var(--primary)] text-sm font-semibold tabular-nums text-[var(--text-primary)] placeholder-[var(--text-disabled)] outline-none';
  const label = 'text-xs font-semibold text-[var(--text-secondary)]';
  const chip = (on: boolean) =>
    `tap min-h-[40px] px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
      on
        ? 'bg-[var(--primary-subtle)] border-[var(--primary)]/60 text-[var(--primary)]'
        : 'bg-[var(--bg-subtle)] border-[var(--border-app)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]'
    }`;
  const tokenButton = (token: Token | null, side: 'a' | 'b') => (
    <button
      type="button"
      onClick={() => setSelecting(side)}
      className="tap flex-1 min-w-0 flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)] hover:border-[var(--border-strong)] text-sm font-semibold text-[var(--text-primary)] cursor-pointer"
    >
      <span className="flex items-center gap-2 min-w-0">
        {token && <TokenIcon symbol={token.symbol} icon={token.icon} size="sm" />}
        <span className="truncate">{token ? token.symbol : 'Choose a token'}</span>
      </span>
      <ChevronDown className="w-4 h-4 shrink-0 text-[var(--text-tertiary)]" />
    </button>
  );
  const amountField = (side: 'a' | 'b') => {
    const token = side === 'a' ? tokenA : tokenB;
    const resolved = side === 'a' ? a : b;
    const { balance } = side === 'a' ? balanceA : balanceB;
    const needed = amounts ? (side === 'a' ? amounts.needsA : amounts.needsB) : true;
    if (!token || !resolved) return null;
    return (
      <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)]">
        {needed ? (
          <>
            <div className="flex items-center justify-between gap-3">
              <input
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="0"
                aria-label={`Amount of ${token.symbol}`}
                value={fieldText(side)}
                onChange={(e) => {
                  const text = e.target.value.replace(',', '.');
                  if (DECIMAL.test(text)) setTyped({ side, text });
                }}
                className="w-full min-w-0 bg-transparent text-lg font-semibold tabular-nums text-[var(--text-primary)] placeholder-[var(--text-disabled)] focus:outline-none"
              />
              <span className="flex items-center gap-1.5 shrink-0 text-sm font-semibold text-[var(--text-primary)]">
                <TokenIcon symbol={token.symbol} icon={token.icon} size="xs" /> {token.symbol}
              </span>
            </div>
            {isConnected && (
              <div className="mt-1 text-[11px] text-[var(--text-tertiary)] tabular-nums">
                Balance: {balance === null ? '—' : displayUnits(balance, resolved.decimals, 4)}
              </div>
            )}
          </>
        ) : (
          <p className="text-xs text-[var(--text-tertiary)]">No {token.symbol} is needed for this range.</p>
        )}
      </div>
    );
  };

  const busyText: Partial<Record<Stage, string>> = {
    checking: 'Checking your balance and testing the deposit.',
    approving: 'Your wallet will ask to let the pool contract use this exact amount, not more.',
    confirming: isNew ? 'Confirm in your wallet. This creates the pool and adds your deposit in one transaction.' : 'Confirm the deposit in your wallet.',
    pending: `Sent. Waiting for ${selectedChain.name}. You can close this window.`,
  };
  const locked = stage === 'approving' || stage === 'confirming';

  return (
    <>
      <Modal
        isOpen={isOpen && selecting === null && !isWalletOpen}
        onClose={onClose}
        title={stage === 'done' ? 'Position opened' : isNew ? 'Create a pool' : 'Add liquidity'}
        subtitle={`On ${selectedChain.name}. Pool contracts: ${poolContractsName(selectedChain.id)}`}
        maxWidth="lg"
        showCloseButton={!locked}
      >
        {stage === 'form' ? (
          <div className="space-y-4">
            <div className="space-y-2">
              <span className={label}>Pair</span>
              <div className="flex items-center gap-2">
                {tokenButton(tokenA, 'a')}
                {tokenButton(tokenB, 'b')}
              </div>
            </div>

            <div className="space-y-2">
              <span className={label}>Fee you earn on each swap</span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {FEES.filter((f) => openFees.includes(f.fee)).map((f) => (
                  <button key={f.fee} type="button" aria-pressed={fee === f.fee} onClick={() => setFee(f.fee)} className={chip(fee === f.fee)}>
                    <span className="block text-sm">{f.fee / 10_000}%</span>
                    <span className="block font-normal text-[11px] text-[var(--text-tertiary)]">{f.text}</span>
                  </button>
                ))}
              </div>
            </div>

            {pairOk && !known && (
              <p className="flex items-center gap-2 text-xs text-[var(--text-tertiary)]">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Reading the pool from the network
              </p>
            )}

            {pairOk && known?.state && (
              <>
                {isNew ? (
                  <div className="space-y-2">
                    <div className="p-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-app)] flex items-start gap-2 text-xs text-[var(--text-secondary)]">
                      <Info className="w-4 h-4 shrink-0 text-[var(--primary)]" />
                      <span>
                        This pool does not exist yet, so you set its first price. If the price is wrong, traders take the difference from your deposit at once.
                      </span>
                    </div>
                    <label htmlFor="start-price" className={label}>
                      Starting price: {tokenB!.symbol} for 1 {tokenA!.symbol}
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="start-price"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        placeholder="0"
                        value={startPrice}
                        onChange={(e) => {
                          const text = e.target.value.replace(',', '.');
                          if (DECIMAL.test(text)) setStartPrice(text);
                        }}
                        className={inputClass}
                      />
                      {market > 0 && (
                        <button type="button" onClick={() => setStartPrice(priceText(market))} className={`${chip(false)} shrink-0`}>
                          Use market
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    Pool price now: 1 {tokenA!.symbol} = {formatRate(price)} {tokenB!.symbol}
                  </p>
                )}

                {offMarket >= 3 && (
                  <div role="alert" className="p-3 rounded-xl bg-[var(--warning)]/10 border border-[var(--warning)]/40 flex items-start gap-2 text-xs text-[var(--text-primary)]">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-[var(--warning)]" />
                    <span>
                      This price is {offMarket.toFixed(offMarket < 10 ? 1 : 0)}% away from the market ({formatRate(market)} {tokenB!.symbol}). You are likely to lose money.
                    </span>
                  </div>
                )}

                <div className="space-y-2">
                  <span className={label}>Price range</span>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                    {(
                      [
                        ['full', 'Full range'],
                        ['wide', 'Wide, 1.5x'],
                        ['near', 'Narrow, 10%'],
                        ['single', `Only ${tokenA!.symbol}`],
                        ['custom', 'Custom'],
                      ] as [RangeMode, string][]
                    ).map(([id, text]) => (
                      <button
                        key={id}
                        type="button"
                        aria-pressed={mode === id}
                        onClick={() => {
                          setMode(id);
                          if (id === 'single') setTyped((t) => (t.side === 'a' ? t : { side: 'a', text: '' }));
                        }}
                        className={chip(mode === id)}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                  {mode === 'custom' && (
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ['Lowest price', customMin, setCustomMin],
                          ['Highest price', customMax, setCustomMax],
                        ] as [string, string, (v: string) => void][]
                      ).map(([text, value, set]) => (
                        <input
                          key={text}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          aria-label={text}
                          placeholder={text}
                          value={value}
                          onChange={(e) => {
                            const next = e.target.value.replace(',', '.');
                            if (DECIMAL.test(next)) set(next);
                          }}
                          className={inputClass}
                        />
                      ))}
                    </div>
                  )}
                  {range && typeof range !== 'string' && (
                    <p className="text-xs text-[var(--text-tertiary)] tabular-nums">
                      From {lowText} to {highText} {tokenB!.symbol} for 1 {tokenA!.symbol}. Outside this range you earn no fees.
                      {mode === 'single' && ` Your ${tokenA!.symbol} is sold for ${tokenB!.symbol} step by step as its price rises.`}
                    </p>
                  )}
                </div>

                <div className="space-y-2">
                  <span className={label}>Deposit</span>
                  {amountField('a')}
                  {amountField('b')}
                </div>

                <div className="flex items-center justify-between text-xs text-[var(--text-tertiary)]">
                  <span>Network fee</span>
                  <span className="tabular-nums text-[var(--text-primary)]">about {networkFee.formattedUSD}</span>
                </div>
              </>
            )}

            {error && (
              <p role="alert" className="p-3 rounded-xl bg-[var(--error-subtle)] border border-[var(--error)]/40 text-xs text-[var(--text-primary)] break-words">
                {error}
              </p>
            )}

            {unlisted.map((t) => (
              <p key={t.address} role="alert" className="text-xs text-[var(--text-primary)]">
                <span className="font-semibold text-[var(--warning)]">Saydex does not list {t.symbol}.</span> Anyone can create a token with this name. If it turns out worthless, you can lose the whole deposit. Check its address:{' '}
                <span className="font-mono break-all">{t.address}</span>
              </p>
            ))}
            {isNew && <p className="text-xs text-[var(--text-tertiary)]">Your new pool will also appear in the public list on the Pools page.</p>}
            {!isConnected || isReadOnly ? (
              <Button variant="primary" size="lg" fullWidth onClick={() => setIsWalletOpen(true)}>
                {isReadOnly && isConnected ? 'Connect a wallet that can sign' : 'Connect Wallet'}
              </Button>
            ) : (
              <Button variant="primary" size="lg" fullWidth disabled={Boolean(problem)} onClick={handleDeposit}>
                {problem || (isNew ? 'Create pool and deposit' : 'Deposit')}
              </Button>
            )}
          </div>
        ) : stage === 'done' || stage === 'waiting' ? (
          <div className="py-6 text-center space-y-4">
            {stage === 'done' ? <CheckCircle2 className="w-12 h-12 mx-auto text-[var(--success)]" /> : <Clock className="w-12 h-12 mx-auto text-[var(--warning)]" />}
            <p className="text-sm text-[var(--text-secondary)] max-w-sm mx-auto">
              {stage === 'done'
                ? `Your position${result?.tokenId ? ` #${result.tokenId}` : ''} is open. It is an NFT in your wallet. You can withdraw whenever you like.`
                : 'The network has not confirmed this yet. It can still go through, so do not send it again.'}
            </p>
            {result && (
              <a href={`${selectedChain.blockExplorerUrl}/tx/${result.hash}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-sm text-[var(--primary)] hover:underline">
                View on explorer <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
            {result?.pool && (
              <Button
                variant="secondary"
                size="md"
                fullWidth
                onClick={() =>
                  void navigator.clipboard.writeText(poolLink(chainId, result.pool!)).then(
                    () => setCopied(true),
                    () => addToast({ type: 'info', title: 'Could not copy the link', description: poolLink(chainId, result.pool!) })
                  )
                }
              >
                {copied ? 'Link copied' : 'Copy a link to this pool'}
              </Button>
            )}
            <Button variant="primary" size="md" fullWidth onClick={onClose}>Close</Button>
          </div>
        ) : (
          <div className="py-10 text-center space-y-4" aria-live="polite">
            <Loader2 className="w-10 h-10 mx-auto animate-spin text-[var(--primary)]" />
            <p className="text-sm text-[var(--text-secondary)] max-w-xs mx-auto">{busyText[stage]}</p>
          </div>
        )}
      </Modal>

      <TokenSelectorModal isOpen={selecting !== null} onClose={() => setSelecting(null)} onSelectToken={choose} selectedToken={(selecting === 'a' ? tokenA : tokenB) || undefined} />
      <WalletModal isOpen={isWalletOpen} onClose={() => setIsWalletOpen(false)} />
    </>
  );
};
