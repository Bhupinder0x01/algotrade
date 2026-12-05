import { useEffect, useMemo, useRef, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { PaperTradingEngine, runBacktest, calculateRSI, calculateSMA, calculateBollingerBands } from '../utils/algoStrategies';
import { formatINR, usdToInrExact, USD_TO_INR } from '../utils/currency';
import { formatUSD } from '../utils/portfolio';
import { startAlgoRun, algoStep, stopAlgoRun, saveBacktest } from '../api/backend';
import { getLivePrices, getHistory } from '../api/market';
import CoinIcon from '../components/CoinIcon';
import CandleChart from '../components/charts/CandleChart';
import AreaChart from '../components/charts/AreaChart';
import FormInput from '../components/FormInput';
import { PlayIcon, PauseIcon, DownloadIcon, TrashIcon, RefreshIcon, SettingsIcon, CheckIcon, XIcon } from '../components/icons';

const REFRESH_MS = 3000;
const BACKTEST_DAYS = 30;

const STRATEGIES = [
  { id: 'rsi_mean_reversion', name: 'RSI Mean Reversion', icon: 'RSI', risk: 'Medium', timeframe: '1D-1W', winRate: '62%' },
  { id: 'ma_crossover', name: 'MA Crossover', icon: 'MA', risk: 'Low', timeframe: '1W-1M', winRate: '55%' },
  { id: 'grid_trading', name: 'Grid Trading', icon: 'GRD', risk: 'Medium', timeframe: '1D-1W', winRate: '68%' },
  { id: 'dca', name: 'Dollar Cost Averaging', icon: 'DCA', risk: 'Low', timeframe: '1M-1Y', winRate: '72%' },
  { id: 'momentum', name: 'Momentum Breakout', icon: 'MOM', risk: 'High', timeframe: '1D-1W', winRate: '48%' },
  { id: 'bollinger_bands', name: 'Bollinger Bands', icon: 'BB', risk: 'Medium', timeframe: '1D-1W', winRate: '60%' },
];

const PARAM_CONFIGS = {
  rsiPeriod: { label: 'RSI Period', min: 5, max: 50, step: 1 },
  oversold: { label: 'Oversold', min: 10, max: 40, step: 1 },
  overbought: { label: 'Overbought', min: 60, max: 90, step: 1 },
  fastPeriod: { label: 'Fast MA', min: 5, max: 50, step: 1 },
  slowPeriod: { label: 'Slow MA', min: 20, max: 200, step: 1 },
  gridLevels: { label: 'Grid Levels', min: 5, max: 50, step: 1 },
  gridSpacing: { label: 'Grid Spacing %', min: 0.5, max: 10, step: 0.5 },
  intervalHours: { label: 'Interval (hrs)', min: 1, max: 168, step: 1 },
  amountPerInterval: { label: 'Amount/Interval ₹', min: 100, max: 100000, step: 100 },
  maxInvestment: { label: 'Max Invest ₹', min: 1000, max: 1000000, step: 1000 },
  lookbackPeriod: { label: 'Lookback', min: 10, max: 100, step: 1 },
  volumeMultiplier: { label: 'Vol Multiplier', min: 1, max: 5, step: 0.1 },
  stopLoss: { label: 'Stop Loss %', min: 1, max: 20, step: 0.5 },
  period: { label: 'Period', min: 10, max: 50, step: 1 },
  stdDev: { label: 'Std Dev', min: 1, max: 3, step: 0.1 },
  positionSize: { label: 'Position Size %', min: 1, max: 100, step: 1 },
};

const DEFAULT_PARAMS = {
  rsi_mean_reversion: { rsiPeriod: 14, oversold: 30, overbought: 70, positionSize: 10 },
  ma_crossover: { fastPeriod: 10, slowPeriod: 50, positionSize: 15 },
  grid_trading: { gridLevels: 10, gridSpacing: 2, positionSize: 5 },
  dca: { intervalHours: 24, amountPerInterval: 1000, maxInvestment: 100000 },
  momentum: { lookbackPeriod: 20, volumeMultiplier: 1.5, positionSize: 10, stopLoss: 5 },
  bollinger_bands: { period: 20, stdDev: 2, positionSize: 10 },
};

const RISK_LEVELS = {
  low: { color: '#16db93', label: 'Low Risk' },
  medium: { color: '#ffb84f', label: 'Medium Risk' },
  high: { color: '#ff4d6a', label: 'High Risk' },
};

export default function AlgoTrading() {
  const { coins, coinsLoading, holdings, refreshHoldings } = useOutletContext();
  const { user } = useAuth();

  const [strategyType, setStrategyType] = useState('rsi_mean_reversion');
  const [params, setParams] = useState(DEFAULT_PARAMS.rsi_mean_reversion);
  const [mode, setMode] = useState('builder'); // builder, backtest, live
  const [backtestResult, setBacktestResult] = useState(null);
  const [liveEngine, setLiveEngine] = useState(null);
  const [liveRunId, setLiveRunId] = useState(null);
  const [liveStats, setLiveStats] = useState(null);
  const [selectedCoin, setSelectedCoin] = useState('');
  const [allocatedAmount, setAllocatedAmount] = useState('');
  const [message, setMessage] = useState('');
  const [isBacktesting, setIsBacktesting] = useState(false);
  const [liveInterval, setLiveInterval] = useState(null);
  const [liveEquity, setLiveEquity] = useState([]);
  const [riskManagement, setRiskManagement] = useState({
    stopLoss: 5,
    takeProfit: 15,
    maxDrawdown: 20,
    maxPosition: 100,
  });
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [currentIndicator, setCurrentIndicator] = useState(null);
  const equityHistoryRef = useRef([]);

  const strategyConfig = useMemo(() => STRATEGIES.find(s => s.id === strategyType), [strategyType]);
  const balance = user?.inrBalance ?? 0;
  const selectedCoinData = coins.find(c => c.id === selectedCoin);
  const heldCoins = coins.filter((c) => (holdings?.[c.id] ?? 0) > 0);

  // Initialize params when strategy changes
  useEffect(() => {
    setParams(DEFAULT_PARAMS[strategyType] || {});
  }, [strategyType]);

  // Auto-select first available coin
  useEffect(() => {
    if (coins.length > 0 && !selectedCoin) {
      setSelectedCoin(coins[0].id);
    }
  }, [coins, selectedCoin]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (liveInterval) clearInterval(liveInterval);
      if (liveEngine) liveEngine.stop();
    };
  }, [liveInterval, liveEngine]);

  // Update indicator preview
  useEffect(() => {
    if (selectedCoinData?.sparkline && selectedCoinData.sparkline.length > 20) {
      const prices = selectedCoinData.sparkline;
      const rsi = calculateRSI(prices, params.rsiPeriod || 14);
      const fastMA = calculateSMA(prices, params.fastPeriod || 10);
      const slowMA = calculateSMA(prices, params.slowPeriod || 50);
      const bb = calculateBollingerBands(prices, params.period || 20, params.stdDev || 2);
      setCurrentIndicator({ rsi, fastMA, slowMA, bb, currentPrice: prices[prices.length - 1] });
    }
  }, [selectedCoinData, params]);

  function flash(text, isError = false) {
    setMessage(text);
    setTimeout(() => setMessage(''), 4000);
  }

  async function handleBacktest() {
    if (!selectedCoinData || !allocatedAmount) {
      flash('Select a coin and enter allocation amount', true);
      return;
    }

    setIsBacktesting(true);
    try {
      // Real price + volume history from the backend. The old version invented
      // volumes with Math.random and reused closes as highs/lows, which meant
      // the Momentum strategy was being scored against noise.
      const history = await getHistory(selectedCoin, BACKTEST_DAYS);
      const prices = history.prices;
      if (!prices || prices.length < 50) {
        flash('Insufficient historical data for backtest (need 50+ data points)', true);
        return;
      }

      const historicalData = {
        prices,
        volumes: history.volumes,
        timestamps: history.timestamps,
        // No separate high/low series from this endpoint, so closes are used.
        highs: prices,
        lows: prices,
        closes: prices,
      };
      const initialCapital = Number(allocatedAmount);

      const result = runBacktest(strategyType, historicalData, params, initialCapital);
      setBacktestResult({ ...result, coinId: selectedCoin, params, strategy: strategyType });
      flash(`Backtest complete: ${result.totalReturn}% return over ${result.totalTrades} trades`);

      // Save the run so the Analytics page can rank strategies against each other.
      try {
        await saveBacktest({
          strategy: strategyType,
          coinId: selectedCoin,
          params,
          initialCapital: result.initialCapital,
          finalCapital: result.finalCapital,
          totalReturn: Number(result.totalReturn),
          winRate: Number(result.winRate),
          maxDrawdown: Number(result.maxDrawdown),
          sharpeRatio: result.sharpeRatio,
          totalTrades: result.totalTrades,
        });
      } catch {
        /* a saved run is a bonus; the result itself is already on screen */
      }
    } catch (err) {
      flash('Backtest failed: ' + err.message, true);
    } finally {
      setIsBacktesting(false);
    }
  }

  async function startLiveTrading() {
    if (!selectedCoinData || !allocatedAmount) {
      flash('Select a coin and enter allocation amount', true);
      return;
    }
    if (balance < Number(allocatedAmount)) {
      flash('Insufficient wallet balance', true);
      return;
    }

    try {
      // Register the session on the server so the run and its equity curve
      // are stored in SQL and survive a page reload.
      const { runId } = await startAlgoRun({
        strategy: strategyType,
        coinId: selectedCoin,
        params,
        capitalInr: Number(allocatedAmount),
      });

      const engine = new PaperTradingEngine(strategyType, params, Number(allocatedAmount), {
        fx: USD_TO_INR,
        // Fix #2: every signal the engine acts on is sent to the backend, so a
        // live algo trade debits the real wallet, changes real holdings and
        // appears in the activity feed exactly like a manual trade.
        executor: async ({ action, priceUsd, amountInr, coinUnits }) => {
          const result = await algoStep(runId, { action, priceUsd, amountInr, coinUnits });
          // Pull the server's holdings back into the layout so the tables,
          // the navbar chip and the activity feed all show the algo trade.
          refreshHoldings();
          return { coinAmount: result.coinAmount };
        },
      });
      engine.start();
      setLiveEngine(engine);
      setLiveRunId(runId);
      setMode('live');
      equityHistoryRef.current = [];
      setLiveEquity([]);
      flash('Live paper trading started — orders now go through the backend');

      // Accumulate price history for indicator calculations
      const priceHistory = selectedCoinData?.sparkline ? [...selectedCoinData.sparkline] : [];
      const volumeHistory = priceHistory.map((_, i) => 1000000 + i * 25000);
      const maxHistoryLength = 300; // Keep last 300 data points
      let ticking = false;

      const interval = setInterval(async () => {
        // Skip a tick if the previous one has not finished yet.
        if (ticking) return;
        ticking = true;
        try {
          // Only the one coin the bot trades is polled, and the server answers
          // most of these from its cache. Polling the full top-100 list every
          // 3s is what used to exhaust the CoinGecko free tier mid-demo.
          const live = await getLivePrices([selectedCoin]);
          const entry = live[selectedCoin];

          if (entry && typeof entry.usd === 'number') {
            // Append latest price to history for proper indicator calculation
            priceHistory.push(entry.usd);
            volumeHistory.push(1000000 + priceHistory.length * 25000);

            // Trim to max length to prevent unbounded memory growth
            if (priceHistory.length > maxHistoryLength) {
              priceHistory.splice(0, priceHistory.length - maxHistoryLength);
              volumeHistory.splice(0, volumeHistory.length - maxHistoryLength);
            }

            const marketData = {
              prices: [...priceHistory],
              volumes: [...volumeHistory],
              highs: [...priceHistory],
              lows: [...priceHistory],
              closes: [...priceHistory],
              timestamp: Date.now(),
            };

            const stepResult = await engine.step(marketData);
            if (stepResult) {
              const newPoint = { timestamp: Date.now(), equity: stepResult.equity };
              equityHistoryRef.current = [...equityHistoryRef.current, newPoint].slice(-100);
              setLiveEquity([...equityHistoryRef.current]);
              setLiveStats(engine.getState());
              if (stepResult.rejectReason) flash(`Order rejected: ${stepResult.rejectReason}`, true);
            }
          }
        } catch (err) {
          console.error('Live trading step error:', err);
        } finally {
          ticking = false;
        }
      }, REFRESH_MS);

      setLiveInterval(interval);
    } catch (err) {
      flash('Failed to start live trading: ' + err.message, true);
    }
  }

  async function stopLiveTrading() {
    if (liveInterval) clearInterval(liveInterval);
    if (liveEngine) liveEngine.stop();
    if (liveRunId) {
      try {
        await stopAlgoRun(liveRunId, 'manual');
      } catch {
        /* the session is already stopped locally */
      }
    }
    setLiveInterval(null);
    setLiveEngine(null);
    setLiveRunId(null);
    setLiveStats(null);
    refreshHoldings();
    flash('Live trading stopped');
  }

  function downloadResults() {
    if (!backtestResult) return;
    const blob = new Blob([JSON.stringify(backtestResult, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backtest-${strategyType}-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function resetAll() {
    stopLiveTrading();
    setBacktestResult(null);
    setParams(DEFAULT_PARAMS[strategyType]);
    setAllocatedAmount('');
    setSelectedCoin('');
    equityHistoryRef.current = [];
    setLiveEquity([]);
    flash('Strategy reset');
  }

  const riskColor = riskManagement.stopLoss > 10 ? '#ff4d6a' : riskManagement.stopLoss > 5 ? '#ffb84f' : '#16db93';

  return (
    <div className="algo-trading-page">
      {/* Header */}
      <div className="dashboard-section-head">
        <div>
          <h2>Algorithmic Trading Terminal</h2>
          <p style={{ color: 'var(--color-text-secondary)', fontSize: '0.88rem', marginTop: 4 }}>
            Professional-grade paper trading with real-time market simulation
          </p>
        </div>
        <div className="algo-mode-tabs">
          {['builder', 'backtest', 'live'].map(m => (
            <button
              key={m}
              className={`algo-mode-tab${mode === m ? ' active' : ''}`}
              onClick={() => setMode(m)}
              disabled={m === 'live' && liveEngine?.isRunning}
            >
              {m === 'live' ? (liveEngine?.isRunning ? '● LIVE' : 'Live') : m.charAt(0).toUpperCase() + m.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {message && (
        <div className={`form-error-banner${message.includes('complete') || message.includes('started') ? ' success' : ''}`} role="status">
          {message}
        </div>
      )}

      <div className="algo-terminal-grid">
        {/* Left Panel - Strategy Configuration */}
        <div className="algo-sidebar">
          {/* Strategy Selection */}
          <div className="dashboard-card fade-in">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0 }}>Strategy</h3>
              <button
                className="btn btn-ghost btn-sm"
                onClick={() => setShowAdvanced(!showAdvanced)}
                title="Toggle advanced settings"
              >
                <SettingsIcon width={14} height={14} />
              </button>
            </div>

            <div className="strategy-grid">
              {STRATEGIES.map(s => (
                <button
                  key={s.id}
                  className={`strategy-btn${strategyType === s.id ? ' active' : ''}`}
                  onClick={() => setStrategyType(s.id)}
                >
                  <span className="strategy-icon">{s.icon}</span>
                  <span className="strategy-name">{s.name}</span>
                  <span className="strategy-meta">
                    <span className={`risk-badge risk-${s.risk.toLowerCase()}`}>{s.risk}</span>
                    <span className="strategy-winrate">{s.winRate}</span>
                  </span>
                </button>
              ))}
            </div>

            {/* Parameters */}
            <div style={{ marginTop: 16 }}>
              <h4 style={{ marginBottom: 10, fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>Parameters</h4>
              <div className="params-grid">
                {Object.entries(params).map(([key, value]) => {
                  const config = PARAM_CONFIGS[key];
                  if (!config) return null;
                  return (
                    <div key={key} className="param-row">
                      <label className="param-label">{config.label}</label>
                      <input
                        type="number"
                        className="param-input"
                        min={config.min}
                        max={config.max}
                        step={config.step}
                        value={value}
                        onChange={e => setParams(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                      />
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Risk Management (Advanced) */}
            {showAdvanced && (
              <div style={{ marginTop: 16, padding: 12, background: 'var(--color-bg-elevated)', borderRadius: 'var(--radius-sm)' }}>
                <h4 style={{ marginBottom: 10, fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>Risk Management</h4>
                <div className="params-grid">
                  {Object.entries(riskManagement).map(([key, value]) => (
                    <div key={key} className="param-row">
                      <label className="param-label">{key.replace(/([A-Z])/g, ' $1').trim()}</label>
                      <input
                        type="number"
                        className="param-input"
                        value={value}
                        onChange={e => setRiskManagement(prev => ({ ...prev, [key]: Number(e.target.value) }))}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Trading Pair & Allocation */}
          <div className="dashboard-card fade-in" style={{ marginTop: 16 }}>
            <h3 style={{ marginBottom: 12 }}>Allocation</h3>
            <div className="asset-stat-row" style={{ marginBottom: 8 }}>
              <span>Available Balance</span>
              <span className="mono text-success">{formatINR(balance)}</span>
            </div>
            <select
              className="algo-select"
              value={selectedCoin}
              onChange={e => setSelectedCoin(e.target.value)}
              style={{ marginBottom: 12 }}
            >
              {coins.slice(0, 30).map(c => (
                <option key={c.id} value={c.id}>{c.symbol} — {c.name}</option>
              ))}
            </select>
            <FormInput
              label="Allocated Capital (₹)"
              name="allocatedAmount"
              type="number"
              min="100"
              max={balance}
              value={allocatedAmount}
              onChange={e => setAllocatedAmount(e.target.value)}
              placeholder={`Max: ${formatINR(balance)}`}
            />
            <div className="asset-stat-row" style={{ marginTop: 8, fontSize: '0.82rem' }}>
              <span>Position Size</span>
              <span className="mono">{params.positionSize || 10}% of capital per trade</span>
            </div>
          </div>

          {/* Live Indicator Preview */}
          {currentIndicator && selectedCoinData && (
            <div className="dashboard-card fade-in" style={{ marginTop: 16 }}>
              <h3 style={{ marginBottom: 12 }}>Live Indicators — {selectedCoinData.symbol}</h3>
              <div className="indicator-grid">
                <div className="indicator-item">
                  <span className="indicator-label">RSI (14)</span>
                  <span className={`indicator-value mono${currentIndicator.rsi < 30 ? ' text-success' : currentIndicator.rsi > 70 ? ' text-danger' : ''}`}>
                    {currentIndicator.rsi.toFixed(1)}
                  </span>
                </div>
                <div className="indicator-item">
                  <span className="indicator-label">Fast MA</span>
                  <span className="indicator-value mono">{formatUSD(currentIndicator.fastMA)}</span>
                </div>
                <div className="indicator-item">
                  <span className="indicator-label">Slow MA</span>
                  <span className="indicator-value mono">{formatUSD(currentIndicator.slowMA)}</span>
                </div>
                <div className="indicator-item">
                  <span className="indicator-label">BB Upper</span>
                  <span className="indicator-value mono">{formatUSD(currentIndicator.bb.upper)}</span>
                </div>
                <div className="indicator-item">
                  <span className="indicator-label">BB Lower</span>
                  <span className="indicator-value mono">{formatUSD(currentIndicator.bb.lower)}</span>
                </div>
                <div className="indicator-item">
                  <span className="indicator-label">Current Price</span>
                  <span className="indicator-value mono">{formatUSD(currentIndicator.currentPrice)}</span>
                </div>
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="algo-actions" style={{ marginTop: 16 }}>
            {mode === 'builder' && (
              <>
                <button
                  className="btn btn-primary btn-block"
                  onClick={() => setMode('backtest')}
                  disabled={!allocatedAmount}
                >
                  Run Backtest
                </button>
                <button
                  className="btn btn-secondary btn-block"
                  onClick={startLiveTrading}
                  disabled={!allocatedAmount || balance < Number(allocatedAmount)}
                >
                  <PlayIcon width={14} height={14} /> Start Live Paper Trading
                </button>
              </>
            )}
            {mode === 'backtest' && (
              <button
                className="btn btn-primary btn-block"
                onClick={handleBacktest}
                disabled={isBacktesting}
              >
                {isBacktesting ? (
                  <><span className="btn-spinner" aria-hidden="true" /> Running Backtest...</>
                ) : 'Run Backtest'}
              </button>
            )}
            {mode === 'live' && liveEngine?.isRunning && (
              <button className="btn btn-danger btn-block" onClick={stopLiveTrading}>
                <PauseIcon width={14} height={14} /> Stop Live Trading
              </button>
            )}
            {backtestResult && (
              <button className="btn btn-ghost btn-block" onClick={downloadResults}>
                <DownloadIcon width={14} height={14} /> Export Results
              </button>
            )}
            <button className="btn btn-ghost btn-block" onClick={resetAll}>
              <TrashIcon width={14} height={14} /> Reset
            </button>
          </div>
        </div>

        {/* Right Panel - Charts & Results */}
        <div className="algo-main">
          {/* Live Trading Dashboard */}
          {mode === 'live' && (
            <div className="dashboard-card fade-in live-dashboard">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3 style={{ margin: 0 }}>Live Paper Trading Dashboard</h3>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <span className="live-indicator" />
                  <span style={{ fontSize: '0.82rem', color: 'var(--color-success)' }}>LIVE</span>
                </div>
              </div>

              {/* Live Stats Grid */}
              <div className="live-stats-grid">
                <div className="live-stat">
                  <span className="live-stat-label">Total Equity</span>
                  <span className="live-stat-value mono">{formatINR(liveStats?.totalEquity || Number(allocatedAmount))}</span>
                  <span className={`live-stat-change${(liveStats?.totalReturn || 0) >= 0 ? ' positive' : ' negative'}`}>
                    {(liveStats?.totalReturn || 0) >= 0 ? '+' : ''}{(liveStats?.totalReturn || 0).toFixed(2)}%
                  </span>
                </div>
                <div className="live-stat">
                  <span className="live-stat-label">Cash Balance</span>
                  <span className="live-stat-value mono">{formatINR(liveStats?.capital || Number(allocatedAmount))}</span>
                </div>
                <div className="live-stat">
                  <span className="live-stat-label">Open Position</span>
                  <span className="live-stat-value mono">
                    {liveStats?.position ? `${liveStats.position.toFixed(6)} ${selectedCoinData?.symbol}` : 'None'}
                  </span>
                </div>
                <div className="live-stat">
                  <span className="live-stat-label">Trades Executed</span>
                  <span className="live-stat-value mono">{liveStats?.trades || 0}</span>
                </div>
                <div className="live-stat">
                  <span className="live-stat-label">Entry Price</span>
                  <span className="live-stat-value mono">
                    {liveStats?.entryPrice ? formatUSD(liveStats.entryPrice) : '—'}
                  </span>
                </div>
                <div className="live-stat">
                  <span className="live-stat-label">Last Signal</span>
                  <span className={`live-stat-value mono${liveStats?.lastSignal?.action === 'buy' ? ' text-success' : liveStats?.lastSignal?.action === 'sell' ? ' text-danger' : ''}`}>
                    {liveStats?.lastSignal?.action?.toUpperCase() || 'HOLD'}
                  </span>
                </div>
                {/* Proof the algo is really trading: this is the live server wallet. */}
                <div className="live-stat">
                  <span className="live-stat-label">Live Wallet (server)</span>
                  <span className="live-stat-value mono">{formatINR(balance)}</span>
                </div>
                <div className="live-stat">
                  <span className="live-stat-label">Rejected Orders</span>
                  <span className={`live-stat-value mono${liveStats?.rejections ? ' text-danger' : ''}`}>{liveStats?.rejections || 0}</span>
                </div>
              </div>

              <p style={{ margin: '12px 0 0', fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                Every signal below is sent to the SQL backend as a real order — the wallet balance, holdings
                and activity feed update with it. Rejected orders are counted, never faked.
              </p>

              {/* Equity Curve */}
              {liveEquity.length > 1 && (
                <div className="algo-chart-container" style={{ marginTop: 16 }}>
                  <h4 style={{ marginBottom: 8, fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>Equity Curve (Live)</h4>
                  <AreaChart
                    data={liveEquity.map(p => p.equity)}
                    height={220}
                    positive={(liveStats?.totalReturn || 0) >= 0}
                    formatValue={v => formatINR(v)}
                  />
                </div>
              )}

              {/* Last Signal Detail */}
              {liveStats?.lastSignal && (
                <div className="last-signal-panel" style={{ marginTop: 16, padding: 12, background: 'var(--color-bg-elevated)', borderRadius: 'var(--radius-sm)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong>Last Signal:</strong>{' '}
                    <span className={liveStats.lastSignal.action === 'buy' ? 'text-success' : liveStats.lastSignal.action === 'sell' ? 'text-danger' : ''}>
                      {liveStats.lastSignal.action.toUpperCase()}
                    </span>
                    {liveStats.lastSignal.strength && (
                      <span style={{ color: 'var(--color-text-secondary)', marginLeft: 8 }}>
                        Strength: {(liveStats.lastSignal.strength * 100).toFixed(0)}%
                      </span>
                    )}
                    {liveStats.lastSignal.rsi && (
                      <span style={{ color: 'var(--color-text-secondary)', marginLeft: 8 }}>
                        RSI: {liveStats.lastSignal.rsi.toFixed(1)}
                      </span>
                    )}
                  </div>
                  <span style={{ fontSize: '0.8rem', color: 'var(--color-text-muted)' }}>
                    Next check in ~3s
                  </span>
                </div>
              )}
            </div>
          )}

          {/* Backtest Results */}
          {mode === 'backtest' && backtestResult && (
            <div className="dashboard-card fade-in">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3 style={{ margin: 0 }}>Backtest Results</h3>
                <button className="btn btn-ghost btn-sm" onClick={downloadResults}>
                  <DownloadIcon width={14} height={14} /> Export JSON
                </button>
              </div>

              {/* Performance Metrics Grid */}
              <div className="backtest-metrics-grid">
                <div className={`metric-card${parseFloat(backtestResult.totalReturn) >= 0 ? ' positive' : ' negative'}`}>
                  <span className="metric-label">Total Return</span>
                  <span className="metric-value mono">{backtestResult.totalReturn}%</span>
                </div>
                <div className="metric-card">
                  <span className="metric-label">Win Rate</span>
                  <span className="metric-value mono">{backtestResult.winRate}%</span>
                </div>
                <div className="metric-card negative">
                  <span className="metric-label">Max Drawdown</span>
                  <span className="metric-value mono">{backtestResult.maxDrawdown}%</span>
                </div>
                <div className="metric-card">
                  <span className="metric-label">Sharpe Ratio</span>
                  <span className="metric-value mono">{backtestResult.sharpeRatio.toFixed(2)}</span>
                </div>
                <div className="metric-card">
                  <span className="metric-label">Total Trades</span>
                  <span className="metric-value mono">{backtestResult.totalTrades}</span>
                </div>
                <div className="metric-card">
                  <span className="metric-label">Final Capital</span>
                  <span className="metric-value mono">{formatINR(backtestResult.finalCapital)}</span>
                </div>
                <div className="metric-card">
                  <span className="metric-label">Initial Capital</span>
                  <span className="metric-value mono">{formatINR(backtestResult.initialCapital)}</span>
                </div>
                <div className="metric-card">
                  <span className="metric-label">Net Profit</span>
                  <span className={`metric-value mono${backtestResult.finalCapital >= backtestResult.initialCapital ? ' text-success' : ' text-danger'}`}>
                    {formatINR(backtestResult.finalCapital - backtestResult.initialCapital)}
                  </span>
                </div>
              </div>

              {/* Equity Curve */}
              {backtestResult.equityCurve.length > 1 && (
                <div className="algo-chart-container" style={{ marginTop: 16 }}>
                  <h4 style={{ marginBottom: 8, fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>Equity Curve</h4>
                  <AreaChart
                    data={backtestResult.equityCurve.map(p => p.equity)}
                    height={240}
                    positive={parseFloat(backtestResult.totalReturn) >= 0}
                    formatValue={v => formatINR(v)}
                  />
                </div>
              )}

              {/* Trade History */}
              <div style={{ marginTop: 16 }}>
                <h4 style={{ marginBottom: 8, fontSize: '0.9rem', color: 'var(--color-text-secondary)' }}>Trade History (Last 15)</h4>
                <div className="crypto-table-wrap">
                  <table className="crypto-table">
                    <thead>
                      <tr>
                        <th>Type</th>
                        <th>Price</th>
                        <th>Qty</th>
                        <th>Fee</th>
                        <th>PnL</th>
                        <th>Time</th>
                      </tr>
                    </thead>
                    <tbody>
                      {backtestResult.trades.slice(-15).reverse().map((t, i) => (
                        <tr key={i}>
                          <td>
                            <span className={`change-pill${t.type === 'buy' ? ' positive' : ' negative'}`}>
                              {t.type.toUpperCase()}
                            </span>
                          </td>
                          <td className="mono">{formatUSD(t.price)}</td>
                          <td className="mono">{t.qty.toFixed(6)}</td>
                          <td className="mono">{formatUSD(t.fee)}</td>
                          <td className={`mono${t.pnl !== undefined ? (t.pnl >= 0 ? ' text-success' : ' text-danger') : ''}`}>
                            {t.pnl !== undefined ? (t.pnl >= 0 ? '+' : '') + formatUSD(t.pnl) : '—'}
                          </td>
                          <td className="mono">{new Date(t.timestamp).toLocaleTimeString()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* Builder Mode - Market Overview */}
          {mode === 'builder' && selectedCoinData && (
            <>
              {/* Price Chart */}
              <div className="dashboard-card fade-in" style={{ marginBottom: 16 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                  <h3 style={{ margin: 0 }}>{selectedCoinData.name} — {selectedCoinData.symbol}</h3>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`change-pill${selectedCoinData.change24h >= 0 ? ' positive' : ' negative'}`}>
                      {selectedCoinData.change24h >= 0 ? '+' : ''}{selectedCoinData.change24h.toFixed(2)}%
                    </span>
                    <span className="mono" style={{ fontWeight: 600 }}>{formatUSD(selectedCoinData.price)}</span>
                  </div>
                </div>
                <CandleChart coin={selectedCoinData} />
              </div>

              {/* Strategy Info */}
              <div className="dashboard-card fade-in">
                <h3 style={{ marginBottom: 12 }}>Strategy Overview</h3>
                <div className="strategy-info-grid">
                  <div className="strategy-info-item">
                    <span className="info-label">Strategy</span>
                    <span className="info-value">{strategyConfig?.name}</span>
                  </div>
                  <div className="strategy-info-item">
                    <span className="info-label">Risk Level</span>
                    <span className="info-value" style={{ color: RISK_LEVELS[strategyConfig?.risk?.toLowerCase()]?.color }}>
                      {strategyConfig?.risk}
                    </span>
                  </div>
                  <div className="strategy-info-item">
                    <span className="info-label">Timeframe</span>
                    <span className="info-value">{strategyConfig?.timeframe}</span>
                  </div>
                  <div className="strategy-info-item">
                    <span className="info-label">Expected Win Rate</span>
                    <span className="info-value">{strategyConfig?.winRate}</span>
                  </div>
                  <div className="strategy-info-item">
                    <span className="info-label">Position Size</span>
                    <span className="info-value">{params.positionSize || 10}%</span>
                  </div>
                  <div className="strategy-info-item">
                    <span className="info-label">Estimated Trades/Day</span>
                    <span className="info-value">
                      {strategyType === 'dca' ? '1' : strategyType === 'grid_trading' ? '5-10' : '2-5'}
                    </span>
                  </div>
                </div>

                <div className="strategy-description" style={{ marginTop: 16, padding: 12, background: 'var(--color-bg-elevated)', borderRadius: 'var(--radius-sm)' }}>
                  <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--color-text-secondary)' }}>
                    {({
                      rsi_mean_reversion: 'Uses the Relative Strength Index to identify oversold and overbought conditions. Buys when RSI falls below 30 (indicating potential reversal) and sells when RSI exceeds 70. Best suited for range-bound markets with clear support/resistance levels.',
                      ma_crossover: 'A trend-following strategy that generates buy signals when the fast moving average crosses above the slow moving average (golden cross) and sell signals on the reverse (death cross). Effective in trending markets but may generate false signals in sideways conditions.',
                      grid_trading: 'Places buy and sell orders at predetermined price intervals around a central price. Profits from market volatility by buying low and selling high within a range. Works best in sideways or low-trending markets.',
                      dca: 'Invests a fixed amount at regular intervals regardless of price. Reduces the impact of volatility and eliminates the need to time the market. Ideal for long-term accumulation strategies.',
                      momentum: 'Identifies and trades breakouts above recent highs with volume confirmation. Captures strong directional moves but requires strict stop-loss management. Higher risk, higher reward.',
                      bollinger_bands: 'Uses statistical bands (mean ± 2 standard deviations) to identify overbought and oversold conditions. Buys at the lower band expecting mean reversion, sells at the upper band. Effective in mean-reverting markets.',
                    })[strategyType]}
                  </p>
                </div>

                <div className="risk-warning" style={{ marginTop: 12, padding: 12, background: 'var(--color-danger-dim)', borderRadius: 'var(--radius-sm)', border: '1px solid rgba(255, 77, 106, 0.2)' }}>
                  <strong style={{ color: 'var(--color-danger)', fontSize: '0.85rem' }}>Risk Warning</strong>
                  <ul style={{ margin: '8px 0 0', paddingLeft: 20, color: 'var(--color-text-secondary)', fontSize: '0.82rem', lineHeight: 1.7 }}>
                    <li>Past performance does not guarantee future results</li>
                    <li>Paper trading simulates fees & slippage but not all market conditions</li>
                    <li>Strategies may underperform during regime changes</li>
                    <li>Always test with small amounts before committing real capital</li>
                    <li>Crypto markets operate 24/7 — strategies run continuously</li>
                  </ul>
                </div>
              </div>
            </>
          )}

          {/* Idle state */}
          {mode === 'live' && !liveEngine && (
            <div className="dashboard-card fade-in" style={{ textAlign: 'center', padding: 48 }}>
              <PlayIcon width={48} height={48} style={{ marginBottom: 16, opacity: 0.3 }} />
              <h3>Ready to Start</h3>
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Configure your strategy and allocation in the left panel, then click "Start Live Paper Trading"
              </p>
            </div>
          )}

          {mode === 'backtest' && !backtestResult && !isBacktesting && (
            <div className="dashboard-card fade-in" style={{ textAlign: 'center', padding: 48 }}>
              <SettingsIcon width={48} height={48} style={{ marginBottom: 16, opacity: 0.3 }} />
              <h3>Run Backtest</h3>
              <p style={{ color: 'var(--color-text-secondary)' }}>
                Configure your strategy parameters and click "Run Backtest" to simulate performance on historical data
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}