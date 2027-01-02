/**
 * Saydex's own fee on transfers between networks. Relay collects it in USDC for the wallet below, which
 * withdraws it at https://relay.link/claim-app-fees. Swaps inside one network carry no fee.
 */

/** In hundredths of a percent: 10 is 0.1%. */
export const BRIDGE_FEE_BPS = 10;

/** The public address that receives the fee. Empty means no fee is charged. Never put a private key here. */
export const BRIDGE_FEE_WALLET: string = '0xB117389a737EFeDE2c73E9af8Ef5366DaBD2662B';

/** What to add to a Relay quote, or null when it carries no fee. */
export function bridgeFee(originChainId: number, destinationChainId: number, wallet = BRIDGE_FEE_WALLET) {
  if (originChainId === destinationChainId || !/^0x[0-9a-fA-F]{40}$/.test(wallet) || /^0x0{40}$/.test(wallet)) return null;
  return { recipient: wallet, fee: String(BRIDGE_FEE_BPS) };
}

/** The part of the fee that goes to whoever invited the visitor, in the same unit. It comes out of ours, so nobody pays more. */
export const REFERRAL_FEE_BPS = 2;

/** All fees to add to a Relay quote. Relay pays each recipient its own part. */
export function bridgeFees(originChainId: number, destinationChainId: number, wallet = BRIDGE_FEE_WALLET, referrer?: string) {
  const fee = bridgeFee(originChainId, destinationChainId, wallet);
  if (!fee) return [];
  if (!referrer || referrer.toLowerCase() === wallet.toLowerCase()) return [fee];
  return [
    { recipient: wallet, fee: String(BRIDGE_FEE_BPS - REFERRAL_FEE_BPS) },
    { recipient: referrer, fee: String(REFERRAL_FEE_BPS) },
  ];
}

/** For the screen: "0.1%", or null while no fee is charged. */
export const BRIDGE_FEE_TEXT = bridgeFee(1, 2) ? `${BRIDGE_FEE_BPS / 100}%` : null;
