import { useCallback, useEffect, useRef, useState } from 'react';
import { Token } from '../types';
import { getBalance } from '../utils/evm';

/** A token balance in base units, straight from the network. Null while it is unknown, which is not the same as zero. */
export function useExactBalance(chainId: number, token: Token | undefined, owner: string | null | undefined) {
  const [state, setState] = useState<{ key: string; value: bigint | null }>({ key: '', value: null });
  const key = token && owner && token.chainId === chainId ? `${chainId}|${token.address}|${owner}` : '';
  const keyRef = useRef(key);
  keyRef.current = key;

  const refresh = useCallback(async () => {
    if (!key || !token || !owner) return;
    try {
      const value = await getBalance(chainId, token.address, owner);
      if (keyRef.current === key) setState({ key, value });
    } catch {
      // The last known figure stays. Every transaction checks the balance again before the wallet opens.
    }
  }, [key]);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => !document.hidden && void refresh(), 15_000);
    return () => clearInterval(timer);
  }, [refresh]);

  return { balance: state.key === key ? state.value : null, refresh };
}
