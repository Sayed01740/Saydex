import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { BRIDGE_FEE_BPS, BRIDGE_FEE_TEXT, REFERRAL_FEE_BPS } from '../../config/fees';
import { POINTS } from '../../config/points';
import type { WalletPoints } from '../../services/pointsService';
import { createReferralCode, referralLink } from '../../services/referralService';
import { Button } from '../common/Button';

/** A wallet's invite link and what it brought. Mount it anew for another wallet. */
export const InvitePanel: React.FC<{ wallet: string; invite: WalletPoints['invite'] }> = ({ wallet, invite }) => {
  const [code, setCode] = useState(invite.code);
  const [isCreating, setIsCreating] = useState(false);
  const [note, setNote] = useState('');

  const create = async () => {
    setIsCreating(true);
    setNote('');
    try {
      setCode(await createReferralCode(wallet));
    } catch {
      setNote('The link could not be made. Try again.');
    } finally {
      setIsCreating(false);
    }
  };
  const copy = async (link: string) => {
    try {
      await navigator.clipboard.writeText(link);
      setNote('Copied.');
      setTimeout(() => setNote(''), 2000);
    } catch {
      setNote('Copying is blocked here. Select the link and copy it.');
    }
  };

  return (
    <div className="p-4 sm:p-5 space-y-4">
      <p className="text-sm text-[var(--text-secondary)]">
        When a friend trades through your link, you get {POINTS.referralPercent}% of their points on top
        {BRIDGE_FEE_TEXT && `, and ${(REFERRAL_FEE_BPS / BRIDGE_FEE_BPS) * 100}% of the Saydex fee on their bridges, in USDC`}. Your friend pays the same and keeps all their points.
      </p>
      {code ? (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            readOnly
            value={referralLink(code)}
            onFocus={(e) => e.target.select()}
            aria-label="Your invite link"
            className="min-w-0 flex-1 rounded-xl border border-[var(--border-app)] bg-[var(--bg-input)] px-3 py-2 font-mono text-base sm:text-sm text-[var(--text-primary)]"
          />
          <Button onClick={() => copy(referralLink(code))} leftIcon={note === 'Copied.' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}>
            Copy link
          </Button>
        </div>
      ) : (
        <Button onClick={create} isLoading={isCreating}>
          Get my link
        </Button>
      )}
      <p role="status" className={note ? 'text-xs text-[var(--text-secondary)]' : 'sr-only'}>
        {note}
      </p>
      {invite.trades > 0 && (
        <p className="text-sm tabular-nums text-[var(--text-primary)]">
          {invite.trades.toLocaleString()} {invite.trades === 1 ? 'trade' : 'trades'} by friends, {invite.points.toLocaleString()} points for you
        </p>
      )}
      {code && BRIDGE_FEE_TEXT && (
        <p className="text-xs text-[var(--text-tertiary)]">
          Your USDC collects at Relay, not in your wallet.{' '}
          <a href="https://relay.link/claim-app-fees" target="_blank" rel="noopener noreferrer" className="tap-area underline hover:text-[var(--text-primary)]">
            See and withdraw it
          </a>{' '}
          with this wallet. Relay takes the network fee out of it.
        </p>
      )}
    </div>
  );
};
