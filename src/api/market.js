/**
 * Market data client.
 *
 * Calls our own backend (/api/market/...), which proxies CoinGecko and caches
 * the result in SQLite. The browser no longer talks to CoinGecko directly, so
 * there is one timeout/retry/rate-limit implementation instead of three, and
 * opening several tabs no longer multiplies the request count.
 *
 * The server already normalizes coins into the shape the UI expects.
 */
import { apiGet } from './client.js';

/** Top coins by market cap, each with a 7-day sparkline array. */
export async function getMarketData(perPage = 100) {
  const data = await apiGet(`/market/coins?perPage=${perPage}`);
  return data.coins ?? [];
}

/** Light, cheap price lookup for a few coins (used by the live algo loop). */
export async function getLivePrices(coinIds) {
  const data = await apiGet(`/market/price?ids=${encodeURIComponent(coinIds.join(','))}`);
  return data.prices ?? {};
}

/** Real OHLC candles, used by the candlestick chart. */
export async function getOhlc(coinId, days = 7) {
  const data = await apiGet(`/market/ohlc?coinId=${encodeURIComponent(coinId)}&days=${days}`);
  return data.candles ?? [];
}

/** Real price + volume series, used by the backtester. */
export async function getHistory(coinId, days = 7) {
  const data = await apiGet(`/market/chart?coinId=${encodeURIComponent(coinId)}&days=${days}`);
  return {
    prices: data.prices ?? [],
    volumes: data.volumes ?? [],
    timestamps: data.timestamps ?? [],
  };
}
