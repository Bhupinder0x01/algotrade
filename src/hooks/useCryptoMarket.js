import { useEffect, useState, useCallback, useRef } from 'react';
import { getMarketData } from '../api/market';

const REFRESH_INTERVAL_MS = 45000;

export default function useCryptoMarket() {
  const [coins, setCoins] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const mountedRef = useRef(true);

  const load = useCallback(async (forceRefresh = false) => {
    try {
      setError('');
      const data = await getMarketData(100, forceRefresh);
      if (mountedRef.current) {
        setCoins(data);
        setLoading(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        setError(err.message || 'Failed to load market data');
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    load();
    const interval = setInterval(() => load(), REFRESH_INTERVAL_MS);
    return () => {
      mountedRef.current = false;
      clearInterval(interval);
    };
  }, [load]);

  const refresh = useCallback(() => load(true), [load]);

  return { coins, loading, error, refresh };
}
