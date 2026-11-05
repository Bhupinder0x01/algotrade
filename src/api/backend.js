/**
 * Frontend API for our Node + SQLite backend.
 *
 * This used to be a fake backend that mutated a JSON blob in localStorage.
 * Now every call is an HTTP request to the Express server, which stores the
 * same data in real SQL tables and returns the refreshed user + holdings.
 *
 * Flow for the viva:
 *   component -> AuthContext.buyCrypto() -> apiPost('/trade/buy')
 *   -> Express route -> tradeService.buyCoin() -> SQLite transaction
 *   -> response -> AuthContext state updated -> pages re-render
 */
import { apiGet, apiPost, apiDelete } from './client.js';

/* ------------------------------------------------------------------ *
 * Auth
 * ------------------------------------------------------------------ */

export async function signupUser({ name, email, password }) {
  const data = await apiPost('/auth/signup', { name, email, password });
  return data.user;
}

export async function loginUser({ email, password, remember }) {
  const data = await apiPost('/auth/login', { email, password, remember });
  return { user: data.user, holdings: data.holdings ?? {} };
}

export async function logoutUser() {
  try {
    await apiPost('/auth/logout');
  } catch {
    /* a failed logout still clears the client state */
  }
}

export async function getSession() {
  try {
    const data = await apiGet('/auth/session');
    return { user: data.user, holdings: data.holdings ?? {} };
  } catch {
    return { user: null, holdings: {} };
  }
}

/* ------------------------------------------------------------------ *
 * Wallet
 * ------------------------------------------------------------------ */

export async function getHoldings() {
  const data = await apiGet('/holdings');
  return data.holdings ?? {};
}

export async function createWallet() {
  const data = await apiPost('/wallet/create');
  return data.user;
}

export async function payViaUpi(upiId, amount) {
  const data = await apiPost('/wallet/upi', { upiId, amount });
  return data.user;
}

/* ------------------------------------------------------------------ *
 * Trades
 * Prices are sent to the server, which recomputes the coin quantity so the
 * client cannot claim more coins than the rupees it actually spent.
 * ------------------------------------------------------------------ */

export async function buyCoin(coin, amountInr, source = 'manual') {
  const data = await apiPost('/trade/buy', {
    coinId: coin.id,
    priceUsd: coin.price,
    amount: amountInr,
    source,
  });
  return data; // { user, holdings, coinAmount }
}

/** Sell by rupee amount. */
export async function sellCoinByInr(coin, amountInr, source = 'manual') {
  const data = await apiPost('/trade/sell', {
    coinId: coin.id,
    priceUsd: coin.price,
    amount: amountInr,
    source,
  });
  return data; // { user, holdings, coinAmount, creditInr }
}

/** Sell an exact number of coins (used by the algo engine and vendor payments). */
export async function sellCoinUnits(coin, units, source = 'manual') {
  const data = await apiPost('/trade/sell', {
    coinId: coin.id,
    priceUsd: coin.price,
    coinUnits: units,
    source,
  });
  return data;
}

export async function swapCoin({ fromCoin, toCoin, fromAmount }) {
  return apiPost('/trade/swap', {
    fromCoinId: fromCoin.id,
    toCoinId: toCoin.id,
    fromAmount,
    fromPriceUsd: fromCoin.price,
    toPriceUsd: toCoin.price,
  });
}

/* ------------------------------------------------------------------ *
 * Orders (checkout)
 * ------------------------------------------------------------------ */

export async function placeOrder({ name, email, items }) {
  return apiPost('/orders', {
    name,
    email,
    items: items.map((item) => ({
      coinId: item.id,
      name: item.name,
      symbol: item.symbol,
      unitInr: item.unitInr,
      quantity: item.quantity,
      priceUsd: item.price,
    })),
  });
}

export async function listOrders() {
  const data = await apiGet('/orders');
  return data.orders ?? [];
}

/* ------------------------------------------------------------------ *
 * Activity feed
 * ------------------------------------------------------------------ */

export async function getActivity(limit = 25) {
  const data = await apiGet(`/activity?limit=${limit}`);
  return data.activity ?? [];
}

/* ------------------------------------------------------------------ *
 * Analytics page
 * ------------------------------------------------------------------ */

export async function getAnalytics() {
  return apiGet('/analytics');
}

export async function saveBacktest(result) {
  return apiPost('/analytics/backtests', result);
}

export async function getSavedBacktests() {
  const data = await apiGet('/analytics/backtests');
  return data.backtests ?? [];
}

export async function removeBacktest(id) {
  return apiDelete(`/analytics/backtests/${id}`);
}

/* ------------------------------------------------------------------ *
 * Algo paper-trading sessions
 * ------------------------------------------------------------------ */

export async function startAlgoRun({ strategy, coinId, params, capitalInr }) {
  return apiPost('/algo/runs', { strategy, coinId, params, capitalInr });
}

export async function algoStep(runId, payload) {
  return apiPost(`/algo/runs/${runId}/step`, payload);
}

export async function stopAlgoRun(runId, stopReason = 'manual') {
  return apiPost(`/algo/runs/${runId}/stop`, { stopReason });
}

export async function getAlgoRuns(limit = 10) {
  const data = await apiGet(`/algo/runs?limit=${limit}`);
  return data.runs ?? [];
}

/* ------------------------------------------------------------------ *
 * Server config (FX rate and order minimums come from the server now)
 * ------------------------------------------------------------------ */

export async function getServerConfig() {
  return apiGet('/config');
}
