import { isAddress } from './evm';

/** A link that opens one pool on its network. Anyone can use it, so a new pool can be found without a listing. */
export const poolLink = (chainId: number, address: string) => `${window.location.origin}/pools?chain=${chainId}&pool=${address}`;

export function readPoolLink(search: string): { chainId: number; address: string } | null {
  const query = new URLSearchParams(search);
  const address = query.get('pool');
  const chainId = Number(query.get('chain'));
  return isAddress(address) && Number.isInteger(chainId) && chainId > 0 ? { chainId, address } : null;
}
