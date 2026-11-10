import { useCallback, useEffect, useMemo, useState } from 'react';
import { Outlet } from 'react-router-dom';
import Sidebar from '../components/Sidebar';
import Navbar from '../components/Navbar';
import { useAuth } from '../context/AuthContext';
import { getHoldings } from '../api/backend';
import useCryptoMarket from '../hooks/useCryptoMarket';
import useActivity from '../hooks/useActivity';
import '../styles/dashboard.css';

const ALERT_THRESHOLD = 3;

export default function DashboardLayout() {
  const { user } = useAuth();
  const [holdings, setHoldings] = useState({});

  const refreshHoldings = useCallback(async () => {
    if (!user?.email) return;
    try {
      setHoldings(await getHoldings());
    } catch {
      /* keep the holdings we already have rather than blanking the page */
    }
  }, [user?.email]);

  useEffect(() => {
    refreshHoldings();
  }, [refreshHoldings]);

  const { activity, refreshActivity } = useActivity(user?.email);
  const { coins, loading: coinsLoading, error: coinsError, refresh } = useCryptoMarket();

  const alerts = useMemo(
    () =>
      coins
        .filter((c) => Math.abs(c.change24h ?? 0) >= ALERT_THRESHOLD)
        .sort((a, b) => Math.abs(b.change24h) - Math.abs(a.change24h))
        .slice(0, 4)
        .map((c) => ({ id: c.id, symbol: c.symbol, change24h: c.change24h })),
    [coins]
  );

  // After any trade, pages call both of these so the sidebar numbers,
  // the holdings tables and the activity feed all agree again.
  function afterTrade() {
    refreshHoldings();
    refreshActivity();
  }

  const outletContext = {
    coins,
    coinsLoading,
    coinsError,
    refresh,
    holdings,
    refreshHoldings: afterTrade,
    activity,
    refreshActivity,
  };

  return (
    <div className="dashboard-shell" id="main-content">
      <Sidebar />
      <div className="dashboard-main">
        <Navbar alerts={alerts} />
        <main className="dashboard-content" role="main">
          <Outlet context={outletContext} />
        </main>
      </div>
    </div>
  );
}
