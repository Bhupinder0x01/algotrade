/**
 * Algorithmic Trading Strategies Engine
 * Implements common trading strategies with realistic simulation
 */

// Strategy Types
export const STRATEGY_TYPES = {
  RSI_MEAN_REVERSION: 'rsi_mean_reversion',
  MA_CROSSOVER: 'ma_crossover',
  GRID_TRADING: 'grid_trading',
  DCA: 'dca',
  MOMENTUM: 'momentum',
  BOLLINGER_BANDS: 'bollinger_bands',
};

export const STRATEGY_CONFIGS = {
  [STRATEGY_TYPES.RSI_MEAN_REVERSION]: {
    name: 'RSI Mean Reversion',
    description: 'Buy when RSI < oversold threshold, sell when RSI > overbought threshold',
    defaultParams: { rsiPeriod: 14, oversold: 30, overbought: 70, positionSize: 10 },
    params: [
      { key: 'rsiPeriod', label: 'RSI Period', type: 'number', min: 5, max: 50, default: 14 },
      { key: 'oversold', label: 'Oversold Threshold', type: 'number', min: 10, max: 40, default: 30 },
      { key: 'overbought', label: 'Overbought Threshold', type: 'number', min: 60, max: 90, default: 70 },
      { key: 'positionSize', label: 'Position Size (%)', type: 'number', min: 1, max: 100, default: 10 },
    ],
  },
  [STRATEGY_TYPES.MA_CROSSOVER]: {
    name: 'Moving Average Crossover',
    description: 'Buy when fast MA crosses above slow MA, sell on reverse crossover',
    defaultParams: { fastPeriod: 10, slowPeriod: 50, positionSize: 15 },
    params: [
      { key: 'fastPeriod', label: 'Fast MA Period', type: 'number', min: 5, max: 50, default: 10 },
      { key: 'slowPeriod', label: 'Slow MA Period', type: 'number', min: 20, max: 200, default: 50 },
      { key: 'positionSize', label: 'Position Size (%)', type: 'number', min: 1, max: 100, default: 15 },
    ],
  },
  [STRATEGY_TYPES.GRID_TRADING]: {
    name: 'Grid Trading',
    description: 'Place buy/sell orders at fixed intervals above/below a reference price',
    defaultParams: { gridLevels: 10, gridSpacing: 2, positionSize: 5 },
    params: [
      { key: 'gridLevels', label: 'Grid Levels', type: 'number', min: 5, max: 50, default: 10 },
      { key: 'gridSpacing', label: 'Spacing (%)', type: 'number', min: 0.5, max: 10, step: 0.5, default: 2 },
      { key: 'positionSize', label: 'Position Size (%)', type: 'number', min: 1, max: 100, default: 5 },
    ],
  },
  [STRATEGY_TYPES.DCA]: {
    name: 'Dollar Cost Averaging',
    description: 'Invest fixed amount at regular intervals regardless of price',
    defaultParams: { intervalHours: 24, amountPerInterval: 1000, maxInvestment: 100000 },
    params: [
      { key: 'intervalHours', label: 'Interval (hours)', type: 'number', min: 1, max: 168, default: 24 },
      { key: 'amountPerInterval', label: 'Amount per Interval', type: 'number', min: 100, max: 100000, default: 1000 },
      { key: 'maxInvestment', label: 'Max Total Investment', type: 'number', min: 1000, max: 1000000, default: 100000 },
    ],
  },
  [STRATEGY_TYPES.MOMENTUM]: {
    name: 'Momentum Breakout',
    description: 'Buy on breakout above recent high with volume confirmation, sell on breakdown below recent low',
    defaultParams: { lookbackPeriod: 20, volumeMultiplier: 1.5, positionSize: 10, stopLoss: 5 },
    params: [
      { key: 'lookbackPeriod', label: 'Lookback Period', type: 'number', min: 10, max: 100, default: 20 },
      { key: 'volumeMultiplier', label: 'Volume Multiplier', type: 'number', min: 1, max: 5, step: 0.1, default: 1.5 },
      { key: 'positionSize', label: 'Position Size (%)', type: 'number', min: 1, max: 100, default: 10 },
      { key: 'stopLoss', label: 'Stop Loss (%)', type: 'number', min: 1, max: 20, default: 5 },
    ],
  },
  [STRATEGY_TYPES.BOLLINGER_BANDS]: {
    name: 'Bollinger Bands',
    description: 'Buy at lower band, sell at upper band with mean reversion',
    defaultParams: { period: 20, stdDev: 2, positionSize: 10 },
    params: [
      { key: 'period', label: 'Period', type: 'number', min: 10, max: 50, default: 20 },
      { key: 'stdDev', label: 'Std Deviation', type: 'number', min: 1, max: 3, step: 0.1, default: 2 },
      { key: 'positionSize', label: 'Position Size (%)', type: 'number', min: 1, max: 100, default: 10 },
    ],
  },
};

// Technical Indicators
export function calculateRSI(prices, period = 14) {
  if (!prices || prices.length < period + 1) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i++) {
    const diff = prices[prices.length - i] - prices[prices.length - i - 1];
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  const avgGain = gains / period;
  const avgLoss = losses / period;
  if (avgLoss === 0) return 100;
  const rs = avgGain / avgLoss;
  return 100 - (100 / (1 + rs));
}

export function calculateSMA(prices, period) {
  if (!prices || prices.length === 0) return 0;
  if (prices.length < period) return prices[prices.length - 1] || 0;
  const sum = prices.slice(-period).reduce((a, b) => a + b, 0);
  return sum / period;
}

export function calculateEMA(prices, period) {
  if (!prices || prices.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = prices[0];
  for (let i = 1; i < prices.length; i++) {
    ema = prices[i] * k + ema * (1 - k);
  }
  return ema;
}

export function calculateBollingerBands(prices, period = 20, stdDev = 2) {
  if (!prices || prices.length === 0) {
    return { upper: 0, middle: 0, lower: 0 };
  }
  if (prices.length < period) {
    const price = prices[prices.length - 1] || 0;
    return { upper: price, middle: price, lower: price };
  }
  const slice = prices.slice(-period);
  const middle = slice.reduce((a, b) => a + b, 0) / period;
  const variance = slice.reduce((sum, p) => sum + Math.pow(p - middle, 2), 0) / period;
  const std = Math.sqrt(variance);
  return {
    upper: middle + stdDev * std,
    middle,
    lower: middle - stdDev * std,
  };
}

export function calculateATR(highs, lows, closes, period = 14) {
  if (!highs || highs.length < period + 1) return 0;
  const trs = [];
  for (let i = 1; i < highs.length; i++) {
    const tr = Math.max(
      highs[i] - lows[i],
      Math.abs(highs[i] - closes[i - 1]),
      Math.abs(lows[i] - closes[i - 1])
    );
    trs.push(tr);
  }
  return calculateSMA(trs, period);
}

// Strategy Signal Generators
export function generateRSISignal(prices, params) {
  if (!prices || prices.length < (params.rsiPeriod || 14) + 1) {
    return { action: 'hold', rsi: 50 };
  }
  const rsi = calculateRSI(prices, params.rsiPeriod);
  const oversold = params.oversold || 30;
  const overbought = params.overbought || 70;

  if (rsi <= oversold) {
    return { action: 'buy', strength: Math.min(1, (oversold - rsi) / oversold + 0.5), rsi };
  }
  if (rsi >= overbought) {
    return { action: 'sell', strength: Math.min(1, (rsi - overbought) / (100 - overbought) + 0.5), rsi };
  }
  return { action: 'hold', rsi };
}

export function generateMACrossoverSignal(prices, params) {
  const fastPeriod = params.fastPeriod || 10;
  const slowPeriod = params.slowPeriod || 50;

  // Need at least slowPeriod + 1 data points to detect a crossover
  if (!prices || prices.length < slowPeriod + 2) {
    return { action: 'hold' };
  }

  const fastMA = calculateSMA(prices, fastPeriod);
  const slowMA = calculateSMA(prices, slowPeriod);
  const prevPrices = prices.slice(0, -1);
  const prevFast = calculateSMA(prevPrices, fastPeriod);
  const prevSlow = calculateSMA(prevPrices, slowPeriod);

  // Golden cross: fast crosses above slow
  if (prevFast <= prevSlow && fastMA > slowMA) {
    return { action: 'buy', strength: 0.8 };
  }
  // Death cross: fast crosses below slow
  if (prevFast >= prevSlow && fastMA < slowMA) {
    return { action: 'sell', strength: 0.8 };
  }
  return { action: 'hold' };
}

export function generateGridSignal(prices, params, context = {}) {
  if (!prices || prices.length === 0) return { action: 'hold' };

  const currentPrice = prices[prices.length - 1];
  const gridSpacing = params.gridSpacing || 2;
  const gridLevels = params.gridLevels || 10;

  // Use the first price in the series (or a stored reference) as the grid center
  const gridCenter = context.gridCenter || prices[0];
  const spacingAbsolute = gridCenter * (gridSpacing / 100);

  if (spacingAbsolute === 0) return { action: 'hold' };

  // How many grid levels away from center are we?
  const level = (currentPrice - gridCenter) / spacingAbsolute;

  // Buy when price drops to or below the lower grid boundary
  if (level <= -(gridLevels / 2)) {
    return { action: 'buy', strength: Math.min(1, Math.abs(level) / gridLevels), gridCenter };
  }
  // Sell when price rises to or above the upper grid boundary
  if (level >= (gridLevels / 2)) {
    return { action: 'sell', strength: Math.min(1, Math.abs(level) / gridLevels), gridCenter };
  }

  // Also generate signals at intermediate grid lines for more active trading
  if (level <= -1) {
    return { action: 'buy', strength: Math.min(1, Math.abs(level) / gridLevels * 0.7), gridCenter };
  }
  if (level >= 1) {
    return { action: 'sell', strength: Math.min(1, Math.abs(level) / gridLevels * 0.7), gridCenter };
  }

  return { action: 'hold', gridCenter };
}

export function generateDCASignal(timestamp, params, lastRun, totalInvested = 0) {
  const maxInvestment = params.maxInvestment || 100000;
  const amountPerInterval = params.amountPerInterval || 1000;

  // Stop buying if we've reached max investment
  if (totalInvested >= maxInvestment) {
    return { action: 'hold' };
  }

  if (!lastRun) return { action: 'buy', strength: 1 };
  const hoursSinceLastRun = (timestamp - lastRun) / (1000 * 60 * 60);
  const intervalHours = params.intervalHours || 24;

  if (hoursSinceLastRun >= intervalHours) {
    return { action: 'buy', strength: 1 };
  }
  return { action: 'hold' };
}

export function generateMomentumSignal(prices, volumes, params, hasPosition = false, entryPrice = 0) {
  const lookback = params.lookbackPeriod || 20;
  if (!prices || prices.length < lookback + 1) return { action: 'hold' };

  const currentPrice = prices[prices.length - 1];
  const lookbackSlice = prices.slice(-(lookback + 1), -1); // exclude current candle
  const recentHigh = Math.max(...lookbackSlice);
  const recentLow = Math.min(...lookbackSlice);

  // Volume analysis
  const validVolumes = volumes && volumes.length >= lookback ? volumes : prices.map(() => 1000000);
  const avgVolume = validVolumes.slice(-lookback).reduce((a, b) => a + b, 0) / lookback;
  const currentVolume = validVolumes[validVolumes.length - 1] || avgVolume;
  const volMultiplier = params.volumeMultiplier || 1.5;
  const volumeConfirmed = currentVolume > avgVolume * volMultiplier;

  // If we have a position, check stop-loss and take-profit
  if (hasPosition && entryPrice > 0) {
    const stopLossPct = (params.stopLoss || 5) / 100;
    const takeProfitPct = stopLossPct * 2; // 2:1 reward-to-risk ratio

    // Stop loss triggered
    if (currentPrice <= entryPrice * (1 - stopLossPct)) {
      return { action: 'sell', strength: 1, reason: 'stop_loss' };
    }
    // Take profit triggered
    if (currentPrice >= entryPrice * (1 + takeProfitPct)) {
      return { action: 'sell', strength: 0.9, reason: 'take_profit' };
    }
    // Momentum reversal: price broke below recent low
    if (currentPrice < recentLow * 0.995) {
      return { action: 'sell', strength: 0.7, reason: 'momentum_reversal' };
    }
  }

  // Buy signal: breakout above recent high with volume confirmation
  if (!hasPosition && currentPrice >= recentHigh * 0.999 && volumeConfirmed) {
    return { action: 'buy', strength: 0.75 };
  }

  // Also buy on strong upward momentum even without volume spike
  if (!hasPosition) {
    const priceChange = (currentPrice - lookbackSlice[0]) / lookbackSlice[0];
    if (priceChange > 0.05) { // 5%+ move up over lookback
      return { action: 'buy', strength: 0.5 };
    }
  }

  return { action: 'hold' };
}

export function generateBollingerSignal(prices, params) {
  const period = params.period || 20;
  if (!prices || prices.length < period) {
    return { action: 'hold' };
  }

  const bands = calculateBollingerBands(prices, period, params.stdDev || 2);
  const currentPrice = prices[prices.length - 1];

  if (bands.lower === 0 && bands.upper === 0) return { action: 'hold' };

  // Buy when price touches or goes below the lower band
  if (currentPrice <= bands.lower) {
    const strength = Math.min(1, (bands.lower - currentPrice) / bands.lower + 0.5);
    return { action: 'buy', strength: Math.abs(strength) || 0.5 };
  }
  // Sell when price touches or goes above the upper band
  if (currentPrice >= bands.upper) {
    const strength = Math.min(1, (currentPrice - bands.upper) / bands.upper + 0.5);
    return { action: 'sell', strength: Math.abs(strength) || 0.5 };
  }

  // Optional: sell near the middle band if we're in a position and price is reverting
  const distanceFromMiddle = (currentPrice - bands.middle) / bands.middle;
  if (distanceFromMiddle > 0 && distanceFromMiddle < 0.01) {
    // Near middle after being above -- could be a mild sell
    return { action: 'hold' };
  }

  return { action: 'hold' };
}

// Master signal generator
export function generateStrategySignal(strategyType, marketData, params, context = {}) {
  const { prices, volumes, timestamp } = marketData;
  const { lastRun, totalInvested, hasPosition, entryPrice, gridCenter } = context;

  switch (strategyType) {
    case STRATEGY_TYPES.RSI_MEAN_REVERSION:
      return generateRSISignal(prices, params);
    case STRATEGY_TYPES.MA_CROSSOVER:
      return generateMACrossoverSignal(prices, params);
    case STRATEGY_TYPES.GRID_TRADING:
      return generateGridSignal(prices, params, { gridCenter });
    case STRATEGY_TYPES.DCA:
      return generateDCASignal(timestamp, params, lastRun, totalInvested || 0);
    case STRATEGY_TYPES.MOMENTUM:
      return generateMomentumSignal(prices, volumes, params, hasPosition || false, entryPrice || 0);
    case STRATEGY_TYPES.BOLLINGER_BANDS:
      return generateBollingerSignal(prices, params);
    default:
      return { action: 'hold' };
  }
}

// Backtesting Engine
export function runBacktest(strategyType, historicalData, params, initialCapital = 100000) {
  const { prices, volumes, highs, lows, closes, timestamps } = historicalData;

  if (!prices || prices.length < 2) {
    return {
      initialCapital,
      finalCapital: initialCapital,
      totalReturn: '0.00',
      totalTrades: 0,
      winRate: '0.00',
      maxDrawdown: '0.00',
      trades: [],
      equityCurve: [],
      sharpeRatio: 0,
    };
  }

  let capital = initialCapital;
  let position = 0;
  let entryPrice = 0;
  let totalInvested = 0;
  let gridCenter = prices[0]; // For grid trading
  const trades = [];
  const equityCurve = [];
  const feeRate = 0.001; // 0.1% trading fee

  // Determine how much data we need before we can start generating signals
  const minDataPoints = getMinDataPoints(strategyType, params);

  for (let i = 0; i < prices.length; i++) {
    const currentPrice = prices[i];

    // Skip until we have enough data for indicators
    if (i < minDataPoints) {
      const currentEquity = capital + (position * currentPrice);
      equityCurve.push({ timestamp: timestamps[i], equity: currentEquity });
      continue;
    }

    const marketData = {
      prices: prices.slice(0, i + 1),
      volumes: volumes ? volumes.slice(0, i + 1) : prices.slice(0, i + 1).map(() => 1000000),
      highs: highs ? highs.slice(0, i + 1) : prices.slice(0, i + 1),
      lows: lows ? lows.slice(0, i + 1) : prices.slice(0, i + 1),
      closes: closes ? closes.slice(0, i + 1) : prices.slice(0, i + 1),
      timestamp: timestamps[i],
    };

    const context = {
      lastRun: trades.length > 0 ? trades[trades.length - 1].timestamp : null,
      totalInvested,
      hasPosition: position > 0,
      entryPrice,
      gridCenter,
    };

    const signal = generateStrategySignal(strategyType, marketData, params, context);

    // Update grid center if signal provides one
    if (signal.gridCenter) {
      gridCenter = signal.gridCenter;
    }

    // Realistic slippage: 0.05-0.3%
    const slippage = 0.0005 + (Math.random() * 0.0025);
    const buyPrice = currentPrice * (1 + slippage);
    const sellPrice = currentPrice * (1 - slippage);

    if (signal.action === 'buy' && position === 0) {
      // Calculate invest amount based on strategy
      let investAmount;
      if (strategyType === STRATEGY_TYPES.DCA) {
        investAmount = Math.min(params.amountPerInterval || 1000, capital * 0.95);
      } else {
        const posSize = params.positionSize || 10;
        investAmount = capital * (posSize / 100);
      }

      // Ensure we don't spend more than available capital
      investAmount = Math.min(investAmount, capital * 0.95);

      if (investAmount > 0 && capital >= investAmount) {
        const qty = investAmount / buyPrice;
        const fee = investAmount * feeRate;
        position = qty;
        entryPrice = buyPrice;
        capital -= (investAmount + fee);
        totalInvested += investAmount;
        trades.push({
          type: 'buy',
          price: buyPrice,
          qty,
          timestamp: timestamps[i],
          fee,
        });
      }
    } else if (signal.action === 'sell' && position > 0) {
      const revenue = position * sellPrice;
      const fee = revenue * feeRate;
      const pnl = (sellPrice - entryPrice) * position - fee;
      capital += (revenue - fee);
      trades.push({
        type: 'sell',
        price: sellPrice,
        qty: position,
        timestamp: timestamps[i],
        fee,
        pnl,
      });
      position = 0;
      entryPrice = 0;
    }

    const currentEquity = capital + (position * currentPrice);
    equityCurve.push({ timestamp: timestamps[i], equity: currentEquity });
  }

  // Close any open position at the end of backtest
  if (position > 0) {
    const finalPrice = prices[prices.length - 1] * (1 - 0.001);
    const revenue = position * finalPrice;
    const fee = revenue * feeRate;
    const pnl = (finalPrice - entryPrice) * position - fee;
    capital += (revenue - fee);
    trades.push({
      type: 'sell',
      price: finalPrice,
      qty: position,
      timestamp: timestamps[timestamps.length - 1],
      fee,
      pnl,
    });
    position = 0;
  }

  const totalReturn = ((capital - initialCapital) / initialCapital) * 100;
  const sellTrades = trades.filter(t => t.type === 'sell');
  const winningTrades = sellTrades.filter(t => t.pnl > 0).length;
  const totalTrades = sellTrades.length;
  const winRate = totalTrades > 0 ? (winningTrades / totalTrades) * 100 : 0;

  // Calculate max drawdown
  let peak = initialCapital;
  let maxDrawdown = 0;
  for (const point of equityCurve) {
    if (point.equity > peak) peak = point.equity;
    const drawdown = ((peak - point.equity) / peak) * 100;
    if (drawdown > maxDrawdown) maxDrawdown = drawdown;
  }

  return {
    initialCapital,
    finalCapital: capital,
    totalReturn: totalReturn.toFixed(2),
    totalTrades,
    winRate: winRate.toFixed(2),
    maxDrawdown: maxDrawdown.toFixed(2),
    trades,
    equityCurve,
    sharpeRatio: calculateSharpeRatio(equityCurve),
  };
}

function getMinDataPoints(strategyType, params) {
  switch (strategyType) {
    case STRATEGY_TYPES.RSI_MEAN_REVERSION:
      return (params.rsiPeriod || 14) + 1;
    case STRATEGY_TYPES.MA_CROSSOVER:
      return (params.slowPeriod || 50) + 2;
    case STRATEGY_TYPES.GRID_TRADING:
      return 2;
    case STRATEGY_TYPES.DCA:
      return 1;
    case STRATEGY_TYPES.MOMENTUM:
      return (params.lookbackPeriod || 20) + 1;
    case STRATEGY_TYPES.BOLLINGER_BANDS:
      return (params.period || 20);
    default:
      return 1;
  }
}

function calculateSharpeRatio(equityCurve) {
  if (!equityCurve || equityCurve.length < 2) return 0;
  const returns = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prev = equityCurve[i - 1].equity;
    if (prev === 0) continue;
    returns.push((equityCurve[i].equity - prev) / prev);
  }
  if (returns.length === 0) return 0;
  const avgReturn = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance = returns.reduce((sum, r) => sum + Math.pow(r - avgReturn, 2), 0) / returns.length;
  const stdDev = Math.sqrt(variance);
  if (stdDev === 0) return 0;
  // Annualized Sharpe ratio (assuming daily data points)
  return (avgReturn / stdDev) * Math.sqrt(252);
}

// Paper Trading Engine (for live simulation)
/**
 * Live trading engine.
 *
 * The engine decides WHAT to trade (strategy signal). The optional `executor`
 * decides nothing — it just carries the order to the backend, so an algo order
 * moves the real wallet, holdings and activity log exactly like a manual one.
 * If the executor rejects the order (not enough balance, for example) the
 * engine records it as a rejection instead of pretending it filled.
 */
export class PaperTradingEngine {
  constructor(strategyType, params, initialCapital = 100000, options = {}) {
    this.strategyType = strategyType;
    this.params = params;
    this.capital = initialCapital;
    this.initialCapital = initialCapital;
    this.position = 0;
    this.entryPrice = 0;
    this.trades = [];
    this.equityCurve = [];
    this.isRunning = false;
    this.lastSignal = null;
    this.lastRun = null;
    this.totalInvested = 0;
    this.gridCenter = null;
    this.lastPrice = null;
    this.entryPriceInr = 0;
    this.fx = Number(options.fx) || 83;
    this.executor = options.executor ?? null;
    this.rejections = 0;
  }

  async step(marketData) {
    if (!this.isRunning) return null;

    const currentPrice = marketData.prices[marketData.prices.length - 1];

    // Initialize grid center on first step
    if (this.gridCenter === null) {
      this.gridCenter = currentPrice;
    }
    if (this.lastPrice === null) {
      this.lastPrice = currentPrice;
    }

    const context = {
      lastRun: this.lastRun,
      totalInvested: this.totalInvested,
      hasPosition: this.position > 0,
      entryPrice: this.entryPrice,
      gridCenter: this.gridCenter,
    };

    const signal = generateStrategySignal(this.strategyType, marketData, this.params, context);
    this.lastSignal = signal;

    // Update grid center if provided
    if (signal.gridCenter) {
      this.gridCenter = signal.gridCenter;
    }

    // Realistic slippage: 0.05-0.3%
    const slippage = 0.0005 + Math.random() * 0.0025;
    const buyPrice = currentPrice * (1 + slippage);
    const sellPrice = currentPrice * (1 - slippage);
    // Capital is rupees, market prices are dollars, so every money calculation
    // here goes through the FX rate.
    const buyPriceInr = buyPrice * this.fx;
    const sellPriceInr = sellPrice * this.fx;
    const feeRate = 0.001;

    let executed = false;
    let rejectReason = null;

    if (signal.action === 'buy' && this.capital > 100 && this.position === 0) {
      let investAmount;
      if (this.strategyType === STRATEGY_TYPES.DCA) {
        investAmount = Math.min(this.params.amountPerInterval || 1000, this.capital * 0.95);
      } else {
        const posSize = this.params.positionSize || 10;
        investAmount = Math.min(this.capital * (posSize / 100), this.capital * 0.95);
      }

      if (investAmount > 0) {
        const qty = investAmount / buyPriceInr;
        const fee = investAmount * feeRate;

        // Carry the order to the backend. If the server refuses it (not enough
        // wallet balance, for example) the engine must NOT book the position.
        let outcome = { coinAmount: qty };
        if (this.executor) {
          outcome = null;
          try {
            outcome = await this.executor({ action: 'buy', priceUsd: buyPrice, amountInr: investAmount });
          } catch (err) {
            rejectReason = err.message || 'order rejected';
          }
          if (!outcome) this.rejections += 1;
        }

        if (outcome) {
          this.position = outcome.coinAmount ?? qty;
          this.entryPrice = buyPrice;
          this.entryPriceInr = buyPriceInr;
          this.capital -= (investAmount + fee);
          this.totalInvested += investAmount;
          this.trades.push({
            type: 'buy',
            price: buyPrice,
            qty: this.position,
            timestamp: marketData.timestamp,
            fee,
          });
          executed = true;
        }
      }
    } else if (signal.action === 'sell' && this.position > 0) {
      const revenue = this.position * sellPriceInr;
      const fee = revenue * feeRate;
      const pnl = revenue - this.position * this.entryPriceInr - fee;

      let outcome = { coinAmount: this.position };
      if (this.executor) {
        outcome = null;
        try {
          outcome = await this.executor({ action: 'sell', priceUsd: sellPrice, coinUnits: this.position });
        } catch (err) {
          rejectReason = err.message || 'order rejected';
        }
        if (!outcome) this.rejections += 1;
      }

      if (outcome) {
        this.capital += (revenue - fee);
        this.trades.push({
          type: 'sell',
          price: sellPrice,
          qty: outcome.coinAmount ?? this.position,
          timestamp: marketData.timestamp,
          fee,
          pnl,
        });
        this.position = 0;
        this.entryPrice = 0;
        this.entryPriceInr = 0;
        executed = true;
      }
    }

    if (executed) this.lastRun = marketData.timestamp;
    this.lastPrice = currentPrice;

    // Equity = cash + position value at the current price, all in INR.
    const currentEquity = this.capital + this.position * currentPrice * this.fx;
    this.equityCurve.push({ timestamp: marketData.timestamp, equity: currentEquity });

    return { signal, executed, equity: currentEquity, rejectReason };
  }

  start() { this.isRunning = true; }
  stop() { this.isRunning = false; }

  getState() {
    // Use the last known price (USD) to value the open position, in INR.
    const lastPrice = this.lastPrice || this.entryPrice || 0;
    const positionValue = this.position * lastPrice * this.fx;
    const currentEquity = this.capital + positionValue;

    return {
      capital: this.capital,
      position: this.position,
      entryPrice: this.entryPrice,
      totalEquity: currentEquity,
      totalReturn: ((currentEquity - this.initialCapital) / this.initialCapital) * 100,
      trades: this.trades.length,
      rejections: this.rejections,
      lastSignal: this.lastSignal,
      isRunning: this.isRunning,
    };
  }

  reset() {
    this.capital = this.initialCapital;
    this.position = 0;
    this.entryPrice = 0;
    this.entryPriceInr = 0;
    this.trades = [];
    this.equityCurve = [];
    this.lastSignal = null;
    this.lastRun = null;
    this.totalInvested = 0;
    this.gridCenter = null;
    this.lastPrice = null;
    this.rejections = 0;
  }
}
