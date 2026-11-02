/**
 * CoinGecko proxy with a shared server-side cache.
 *
 * Two problems this solves:
 *  1. Rate limits. The browser used to fetch the top-100 list (with sparkline
 *     data, the heaviest payload CoinGecko serves) once per dashboard poll, and
 *     the live algo loop fetched the same thing every 3 seconds. Now the server
 *     holds one cached copy per bucket and every client shares it.
 *  2. CORS and a single place to implement timeout + retry + rate-limit
 *     handling, which the README already claimed but the client never had.
 */
import { db } from '../db.js';

const BASE_URL = process.env.VITE_COINGECKO_BASE_URL || 'https://api.coingecko.com/api/v3';
const MARKET_TTL_MS = Number(process.env.MARKET_CACHE_TTL_MS) || 30_000;
const SIMPLE_TTL_MS = Number(process.env.SIMPLE_CACHE_TTL_MS) || 5_000;
const TIMEOUT_MS = 10_000;
const MAX_ATTEMPTS = 3;

class UpstreamError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function fetchJson(url, { attempts = MAX_ATTEMPTS } = {}) {
  let lastError;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { accept: 'application/json', 'user-agent': 'algotrade/2.0' },
      });

      if (res.status === 429) {
        const retryAfter = Number(res.headers.get('retry-after')) || 0;
        // CoinGecko's free tier answers 429 with a retry-after it actually means.
        // Honour it (up to 30s) instead of burning the remaining attempts instantly.
        if (attempt < attempts && retryAfter > 0 && retryAfter <= 30) {
          await sleep(Math.max(1000, retryAfter * 1000));
          continue;
        }
        if (attempt < attempts) {
          await sleep(2000 * attempt);
          continue;
        }
        throw new UpstreamError(429, 'Market data provider is rate-limiting requests. Showing last known prices.');
      }
      if (!res.ok) throw new UpstreamError(502, `Market data request failed (HTTP ${res.status}).`);

      return await res.json();
    } catch (err) {
      lastError = err;
      if (err.name === 'AbortError') {
        lastError = new UpstreamError(504, 'Market data request timed out.');
      }
      // Exponential backoff: 500ms, 1000ms, ...
      if (attempt < attempts) await sleep(500 * 2 ** (attempt - 1));
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new UpstreamError(502, 'Could not reach market data provider.');
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/* ------------------------------------------------------------------ *
 * Cache stored in SQLite so restarts stay warm and all instances agree.
 * ------------------------------------------------------------------ */

function readCache(bucket) {
  const row = db.prepare('SELECT payload, fetched_at FROM market_cache WHERE bucket = ?').get(bucket);
  if (!row) return null;
  return { payload: safeParse(row.payload), fetchedAt: row.fetched_at };
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function writeCache(bucket, payload) {
  db.prepare(
    `INSERT INTO market_cache (bucket, payload, fetched_at)
     VALUES (?, ?, ?)
     ON CONFLICT (bucket) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`
  ).run(bucket, JSON.stringify(payload), Date.now());
}

/**
 * Return { data, cachedAt, fromCache }.
 * On upstream failure a stale entry is served instead of nothing, so a
 * CoinGecko outage does not blank the dashboard.
 */
async function cachedFetch(bucket, ttlMs, producer) {
  const now = Date.now();
  const hit = readCache(bucket);
  if (hit && hit.payload && now - hit.fetchedAt < ttlMs) {
    return { data: hit.payload, cachedAt: hit.fetchedAt, fromCache: true };
  }
  try {
    const data = await producer();
    writeCache(bucket, data);
    return { data, cachedAt: now, fromCache: false };
  } catch (err) {
    if (hit?.payload) return { data: hit.payload, cachedAt: hit.fetchedAt, fromCache: true, stale: true };
    throw err;
  }
}

/* ------------------------------------------------------------------ *
 * Normalizers — same coin shape the frontend already expects.
 * ------------------------------------------------------------------ */

function normalizeMarket(coin) {
  return {
    id: coin.id,
    symbol: String(coin.symbol || coin.id).toUpperCase(),
    name: coin.name,
    price: coin.current_price,
    change24h: coin.price_change_percentage_24h || 0,
    marketCap: coin.market_cap,
    image: coin.image,
    sparkline: coin.sparkline_in_7d ? coin.sparkline_in_7d.price : [],
  };
}

export async function getMarketCoins(perPage = 100) {
  const size = Math.min(Math.max(Number(perPage) || 100, 1), 250);
  const bucket = `markets:${size}`;
  const url = `${BASE_URL}/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=${size}&page=1&sparkline=true`;
  const { data, cachedAt, fromCache, stale } = await cachedFetch(bucket, MARKET_TTL_MS, async () => {
    const raw = await fetchJson(url);
    return raw.map(normalizeMarket);
  });
  return { coins: data, cachedAt, fromCache, stale };
}

/** Light single-coin price, for the live algo loop (no sparkline payload). */
export async function getSimplePrice(coinIds) {
  const ids = String(coinIds)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 20);
  if (!ids.length) throw new UpstreamError(400, 'No coins requested.');

  const bucket = `simple:${ids.slice().sort().join(',')}`;
  const url = `${BASE_URL}/simple/price?ids=${encodeURIComponent(ids.join(','))}&vs_currencies=usd&include_24hr_change=true`;
  const { data, cachedAt, fromCache } = await cachedFetch(bucket, SIMPLE_TTL_MS, () => fetchJson(url));
  return { prices: data, cachedAt, fromCache };
}

/**
 * Real OHLCV candles for a coin. The old backtester fabricated highs/lows from
 * closes and invented random volumes, which made candle charts cosmetic and
 * volume-based signals meaningless. This endpoint returns genuine bars.
 */
export async function getOhlc(coinId, days = 7) {
  const id = String(coinId).trim();
  const d = Math.min(Math.max(Number(days) || 7, 1), 30);
  const bucket = `ohlc:${id}:${d}`;
  const url = `${BASE_URL}/coins/${encodeURIComponent(id)}/ohlc?vs_currency=usd&days=${d}`;
  const { data, cachedAt, fromCache } = await cachedFetch(bucket, MARKET_TTL_MS, () => fetchJson(url));

  const candles = Array.isArray(data) ? data.map((row) => ({ t: row[0], open: row[1], high: row[2], low: row[3], close: row[4] })) : [];
  return { candles, cachedAt, fromCache };
}

/** Daily close + volume series, used to make backtests reproducible and honest. */
export async function getMarketChart(coinId, days = 7) {
  const id = String(coinId).trim();
  const d = Math.min(Math.max(Number(days) || 7, 1), 90);
  const bucket = `chart:${id}:${d}`;
  const url = `${BASE_URL}/coins/${encodeURIComponent(id)}/market_chart?vs_currency=usd&days=${d}`;
  const { data, cachedAt, fromCache } = await cachedFetch(bucket, MARKET_TTL_MS, () => fetchJson(url));

  const prices = data?.prices ?? [];
  const volumes = data?.total_volumes ?? [];
  return {
    timestamps: prices.map((p) => p[0]),
    prices: prices.map((p) => p[1]),
    volumes: volumes.map((v) => v[1]),
    cachedAt,
    fromCache,
  };
}

export { UpstreamError };
