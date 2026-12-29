import { useEffect, useState } from 'react';
import { gasService, LiveGasData } from '../services/gasService';

/** An estimate of the network fee for a transaction of this size, refreshed while the page is visible. */
export function useNetworkFee(chainId: number, gasUnits: number): LiveGasData {
  const [data, setData] = useState<LiveGasData>(() => gasService.getGasDataSync(chainId, gasUnits));
  useEffect(() => {
    let current = true;
    setData(gasService.getGasDataSync(chainId, gasUnits));
    const load = () =>
      gasService.fetchLiveGasData(chainId, gasUnits).then(
        // A request shared with another caller may be for another size, so take the size again from here.
        () => current && setData(gasService.getGasDataSync(chainId, gasUnits)),
        () => {}
      );
    void load();
    const timer = setInterval(() => !document.hidden && void load(), 12_000);
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [chainId, gasUnits]);
  return data;
}
