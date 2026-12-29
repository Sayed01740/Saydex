import { useSyncExternalStore } from 'react';

/**
 * Finds every wallet in the browser through EIP-6963, the standard that RainbowKit and ConnectKit use.
 * Each wallet announces itself with its own name, icon and provider, so several can be installed side by side.
 */
export interface DiscoveredWallet {
  /** How the rest of the app refers to this wallet, for example "rdns:me.rainbow". */
  id: `rdns:${string}`;
  name: string;
  icon: string;
  provider: any;
}

/** Wallets that already have their own entry in the list. */
const KNOWN: Record<string, string> = {
  metamask: 'io.metamask',
  rabby: 'io.rabby',
  coinbase: 'com.coinbase.wallet',
  phantom: 'app.phantom',
};

let wallets: DiscoveredWallet[] = [];
const listeners = new Set<() => void>();

if (typeof window !== 'undefined') {
  window.addEventListener('eip6963:announceProvider', (event) => {
    const { info, provider } = (event as CustomEvent).detail || {};
    if (typeof info?.rdns !== 'string' || typeof info.name !== 'string' || !provider?.request) return;
    const id = `rdns:${info.rdns}` as const;
    if (wallets.some((w) => w.id === id)) return;
    // Only pictures that come with the announcement, so opening the list never calls another site.
    const icon = typeof info.icon === 'string' && info.icon.startsWith('data:image/') ? info.icon : '';
    wallets = [...wallets, { id, name: info.name.slice(0, 40), icon, provider }];
    listeners.forEach((notify) => notify());
  });
  window.dispatchEvent(new Event('eip6963:requestProvider'));
}

/** Accepts both "metamask" and "rdns:io.metamask". */
export function findDiscoveredWallet(type?: string | null): DiscoveredWallet | undefined {
  if (!type) return undefined;
  const id = KNOWN[type] ? `rdns:${KNOWN[type]}` : type;
  return wallets.find((w) => w.id === id);
}

const subscribe = (notify: () => void) => {
  listeners.add(notify);
  return () => void listeners.delete(notify);
};

export const useDiscoveredWallets = (): DiscoveredWallet[] => useSyncExternalStore(subscribe, () => wallets, () => wallets);

/** The wallets to add below the ones Saydex lists by name. */
export function useOtherWallets(): { id: DiscoveredWallet['id'] | 'injected'; name: string }[] {
  const found = useDiscoveredWallets();
  const others = found.filter((w) => !Object.values(KNOWN).includes(w.id.slice(5)));
  if (others.length || found.length || typeof window === 'undefined') return others;
  // A wallet app's own browser may give a provider without announcing it.
  const eth = (window as any).ethereum;
  const listed = eth?.isMetaMask || eth?.isRabby || eth?.isCoinbaseWallet || eth?.isPhantom;
  return eth?.request && !listed ? [{ id: 'injected', name: 'Browser wallet' }] : others;
}
