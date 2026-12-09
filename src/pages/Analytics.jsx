import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { getAnalytics, getSavedBacktests, removeBacktest } from '../api/backend';
import AreaChart from '../components/charts/AreaChart';
import { formatINR, formatINRPrecise } from '../utils/currency';

/**
 * Analytics page.
 *
 * This is the feature that only a real database makes possible. Every number
 * below comes from a SQL aggregate over the transactions table (GROUP BY coin,
 * GROUP BY day, GROUP BY source, GROUP BY strategy) rather than being rebuilt
 * in JavaScript on each page load.
 */
export default function Analytics() {
  const [data, setData] = useState(null);
  const [saved, setSaved] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('assets'); // assets, daily, sources, strategies

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [snapshot, backtests] = await Promise.all([getAnalytics(), getSavedBacktests()]);
      setData(snapshot);
      setSaved(backtests);
    } catch (err) {
      setError(err.message || 'Could not load analytics.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleDelete(id) {
    try {
      await removeBacktest(id);
      setSaved((prev) => prev.filter((b) => b.id !== id));
    } catch (err) {
      setError(err.message);
    }
  }

  // Totals across every asset row, for the summary cards.
  const totals = useMemo(() => {
    const assets = data?.assets ?? [];
    return assets.reduce(
      (acc, a) => ({
        realized: acc.realized + a.realizedPnlInr,
        unrealized: acc.unrealized + (a.unrealizedPnlInr ?? 0),
        invested: acc.invested + a.investedInr,
        fees: acc.fees + a.feesInr,
      }),
      { realized: 0, unrealized: 0, invested: 0, fees: 0 }
    );
  }, [data]);

  const netPnl = totals.realized + totals.unrealized;
  const dailyFlow = data?.dailyFlow ?? [];

  if (loading) {
    return (
      <>
        <div className="dashboard-section-head">
          <h2>Analytics</h2>
        </div>
        <div className="table-status fade-in">
          <span className="spinner" />
          <p>Running SQL aggregates...</p>
        </div>
      </>
    );
  }

  if (error) {
    return (
      <>
        <div className="dashboard-section-head">
          <h2>Analytics</h2>
        </div>
        <div className="form-error-banner" role="alert">
          {error} <button className="link-accent" onClick={load}>Retry</button>
        </div>
      </>
    );
  }

  const w = data.wallet;

  return (
    <>
      <div className="dashboard-section-head">
        <div>
          <h2>Analytics</h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.88rem', marginTop: 4 }}>
            Portfolio P&amp;L and trading behaviour, computed by SQL queries over your transaction history.
          </p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={load}>
          Refresh
        </button>
      </div>

      {/* ---------- Summary ---------- */}
      <section className="stat-grid" style={{ marginBottom: 24 }}>
        <div className="analytics-card">
          <span className="analytics-card-label">Total funded via UPI</span>
          <span className="analytics-card-value mono">{formatINR(w.fundedInr)}</span>
        </div>
        <div className="analytics-card">
          <span className="analytics-card-label">Total invested</span>
          <span className="analytics-card-value mono">{formatINR(totals.invested)}</span>
        </div>
        <div className="analytics-card">
          <span className="analytics-card-label">Realized P&amp;L</span>
          <span className={`analytics-card-value mono ${totals.realized >= 0 ? 'text-success' : 'text-danger'}`}>
            {formatINRPrecise(totals.realized)}
          </span>
        </div>
        <div className="analytics-card">
          <span className="analytics-card-label">Unrealized P&amp;L</span>
          <span className={`analytics-card-value mono ${totals.unrealized >= 0 ? 'text-success' : 'text-danger'}`}>
            {totals.unrealized === 0 && !data.assets.some((a) => a.unrealizedPnlInr !== null)
              ? '—'
              : formatINRPrecise(totals.unrealized)}
          </span>
        </div>
        <div className="analytics-card">
          <span className="analytics-card-label">Net P&amp;L</span>
          <span className={`analytics-card-value mono ${netPnl >= 0 ? 'text-success' : 'text-danger'}`}>
            {formatINRPrecise(netPnl)}
          </span>
        </div>
        <div className="analytics-card">
          <span className="analytics-card-label">Events / fees paid</span>
          <span className="analytics-card-value mono">
            {w.eventCount} &middot; {formatINR(w.feesInr)}
          </span>
        </div>
      </section>

      {/* ---------- Tabs ---------- */}
      <div className="algo-mode-tabs" style={{ marginBottom: 16 }}>
        {[
          ['assets', 'Per Asset'],
          ['daily', 'Daily Flow'],
          ['sources', 'Manual vs Algo'],
          ['strategies', 'Strategy Leaderboard'],
        ].map(([key, label]) => (
          <button
            key={key}
            className={`algo-mode-tab${tab === key ? ' active' : ''}`}
            onClick={() => setTab(key)}
          >
            {label}
          </button>
        ))}
      </div>

      {/* ---------- Per-asset ledger ---------- */}
      {tab === 'assets' && (
        <section className="dashboard-card fade-in">
          {data.assets.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)' }}>
              No trades yet. Buy something on the{' '}
              <Link to="/dashboard/market" className="link-accent">Market</Link> page and it will appear here.
            </p>
          ) : (
            <div className="crypto-table-wrap">
              <table className="crypto-table">
                <thead>
                  <tr>
                    <th>Asset</th>
                    <th>Trades</th>
                    <th>Held</th>
                    <th>Invested</th>
                    <th>Avg buy</th>
                    <th>Market value</th>
                    <th>Realized P&amp;L</th>
                    <th>Unrealized P&amp;L</th>
                  </tr>
                </thead>
                <tbody>
                  {data.assets.map((a) => (
                    <tr key={a.coinId}>
                      <td>
                        <Link to={`/dashboard/asset/${a.coinId}`} className="link-accent">
                          {a.coinId}
                        </Link>
                      </td>
                      <td className="mono">{a.tradeCount}</td>
                      <td className="mono">{a.remainingUnits.toFixed(6)}</td>
                      <td className="mono">{formatINR(a.investedInr)}</td>
                      <td className="mono">{formatINR(a.avgBuyPriceInr)}</td>
                      <td className="mono">{a.marketValueInr === null ? '—' : formatINR(a.marketValueInr)}</td>
                      <td className={`mono ${a.realizedPnlInr >= 0 ? 'text-success' : 'text-danger'}`}>
                        {formatINRPrecise(a.realizedPnlInr)}
                      </td>
                      <td className={`mono ${a.unrealizedPnlInr === null ? '' : a.unrealizedPnlInr >= 0 ? 'text-success' : 'text-danger'}`}>
                        {a.unrealizedPnlInr === null ? '—' : formatINRPrecise(a.unrealizedPnlInr)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)', marginTop: 12 }}>
            Realized P&amp;L uses average cost: each unit sold is costed at the average price paid for that coin.
            Unrealized P&amp;L values what is still held at the current market price.
          </p>
        </section>
      )}

      {/* ---------- Daily flow ---------- */}
      {tab === 'daily' && (
        <section className="dashboard-card fade-in">
          <h3 style={{ marginBottom: 12 }}>Buy volume by day (last 30 days)</h3>
          {dailyFlow.length < 2 ? (
            <p style={{ color: 'var(--color-text-secondary)' }}>
              Not enough days of activity yet to draw a trend.
            </p>
          ) : (
            <AreaChart
              data={dailyFlow.map((d) => d.buy)}
              height={220}
              positive
              showBubble
              formatValue={(v) => formatINR(v)}
            />
          )}
          {dailyFlow.length > 0 && (
            <div className="crypto-table-wrap" style={{ marginTop: 16 }}>
              <table className="crypto-table">
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Bought</th>
                    <th>Sold</th>
                    <th>Top-ups</th>
                    <th>Fees</th>
                    <th>Events</th>
                  </tr>
                </thead>
                <tbody>
                  {dailyFlow.map((d) => (
                    <tr key={d.day}>
                      <td className="mono">{d.day}</td>
                      <td className="mono">{formatINR(d.buy)}</td>
                      <td className="mono">{formatINR(d.sell)}</td>
                      <td className="mono">{formatINR(d.topup)}</td>
                      <td className="mono">{formatINR(d.fees)}</td>
                      <td className="mono">{d.events}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ---------- Manual vs algo ---------- */}
      {tab === 'sources' && (
        <section className="dashboard-card fade-in">
          <h3 style={{ marginBottom: 12 }}>Who is doing the trading</h3>
          {data.sources.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)' }}>No trades recorded yet.</p>
          ) : (
            <>
              {data.sources.map((s) => (
                <div key={s.source} style={{ marginBottom: 14 }}>
                  <div className="asset-stat-row">
                    <span>
                      {s.source === 'algo'
                        ? 'Algorithmic (live paper trading)'
                        : s.source === 'checkout'
                          ? 'Cart checkout'
                          : 'Manual (market / asset page)'}
                    </span>
                    <span className="mono">
                      {formatINR(s.volumeInr)} &middot; {s.trades} trades &middot; {s.sharePercent.toFixed(1)}%
                    </span>
                  </div>
                  <div style={{ height: 8, background: 'var(--color-bg-elevated)', borderRadius: 999, overflow: 'hidden' }}>
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.max(2, s.sharePercent)}%`,
                        background: s.source === 'algo' ? 'var(--color-accent, #4f7cff)' : 'var(--color-success)',
                      }}
                    />
                  </div>
                </div>
              ))}
              <p style={{ fontSize: '0.78rem', color: 'var(--color-text-muted)' }}>
                Every order records which path placed it, so this comparison is a single GROUP BY query.
              </p>
            </>
          )}
        </section>
      )}

      {/* ---------- Strategy leaderboard ---------- */}
      {tab === 'strategies' && (
        <section className="dashboard-card fade-in">
          <h3 style={{ marginBottom: 12 }}>Strategy leaderboard</h3>
          {data.leaderboard.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)' }}>
              No backtests saved yet. Run one from the{' '}
              <Link to="/dashboard/algo" className="link-accent">Algo Trading</Link> page — each run is saved
              automatically.
            </p>
          ) : (
            <div className="crypto-table-wrap">
              <table className="crypto-table">
                <thead>
                  <tr>
                    <th>Strategy</th>
                    <th>Runs</th>
                    <th>Avg return</th>
                    <th>Best return</th>
                    <th>Avg win rate</th>
                    <th>Avg drawdown</th>
                    <th>Avg Sharpe</th>
                    <th>Trades</th>
                  </tr>
                </thead>
                <tbody>
                  {data.leaderboard.map((r) => (
                    <tr key={r.strategy}>
                      <td>{r.strategy}</td>
                      <td className="mono">{r.runs}</td>
                      <td className={`mono ${r.avg_return >= 0 ? 'text-success' : 'text-danger'}`}>{r.avg_return.toFixed(2)}%</td>
                      <td className="mono">{r.best_return.toFixed(2)}%</td>
                      <td className="mono">{r.avg_win_rate.toFixed(1)}%</td>
                      <td className="mono">{r.avg_drawdown.toFixed(2)}%</td>
                      <td className={`mono ${r.avg_sharpe >= 0 ? 'text-success' : 'text-danger'}`}>{r.avg_sharpe.toFixed(2)}</td>
                      <td className="mono">{r.total_trades}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <h3 style={{ margin: '22px 0 12px' }}>Saved backtests</h3>
          {saved.length === 0 ? (
            <p style={{ color: 'var(--color-text-secondary)' }}>Nothing saved yet.</p>
          ) : (
            <div className="crypto-table-wrap">
              <table className="crypto-table">
                <thead>
                  <tr>
                    <th>Strategy</th>
                    <th>Coin</th>
                    <th>Capital</th>
                    <th>Final</th>
                    <th>Return</th>
                    <th>Win rate</th>
                    <th>Drawdown</th>
                    <th>Trades</th>
                    <th>Run at</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {saved.map((b) => (
                    <tr key={b.id}>
                      <td>{b.strategy}</td>
                      <td>{b.coinId}</td>
                      <td className="mono">{formatINR(b.initialInr)}</td>
                      <td className="mono">{formatINR(b.finalInr)}</td>
                      <td className={`mono ${b.total_return >= 0 ? 'text-success' : 'text-danger'}`}>{b.total_return.toFixed(2)}%</td>
                      <td className="mono">{b.win_rate.toFixed(1)}%</td>
                      <td className="mono">{b.max_drawdown.toFixed(2)}%</td>
                      <td className="mono">{b.trade_count}</td>
                      <td className="mono">{b.created_at}</td>
                      <td>
                        <button className="btn btn-ghost btn-sm" onClick={() => handleDelete(b.id)}>
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* ---------- Recent trades ---------- */}
      <section className="dashboard-card fade-in" style={{ marginTop: 20 }}>
        <h3 style={{ marginBottom: 12 }}>Largest trades</h3>
        {data.topTrades.length === 0 ? (
          <p style={{ color: 'var(--color-text-secondary)' }}>No trades yet.</p>
        ) : (
          <div className="crypto-table-wrap">
            <table className="crypto-table">
              <thead>
                <tr>
                  <th>Type</th>
                  <th>Asset</th>
                  <th>Amount</th>
                  <th>Value</th>
                  <th>Via</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {data.topTrades.map((t) => (
                  <tr key={t.id}>
                    <td className={t.type === 'buy' ? 'text-success' : t.type === 'sell' ? 'text-danger' : ''}>{t.type}</td>
                    <td>
                      {t.type === 'swap' ? `${t.coin_id} → ${t.to_coin_id}` : t.coin_id}
                    </td>
                    <td className="mono">{(t.coin_amount ?? 0).toFixed(6)}</td>
                    <td className="mono">{formatINR(t.inr)}</td>
                    <td>{t.source}</td>
                    <td className="mono">{t.created_at}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
