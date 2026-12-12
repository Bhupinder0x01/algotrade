/**
 * Portfolio analytics.
 *
 * This is the part of the app that only a real database can do: the numbers
 * are computed by SQL GROUP BY aggregates over the transactions table rather
 * than being rebuilt in JavaScript on every page load. Adding a second user
 * costs nothing, and the queries scale with the data instead of the code.
 */
import { db, toInr, toPaise } from '../db.js';

const USD_TO_INR = Number(process.env.VITE_USD_TO_INR_RATE) || 83;

/**
 * Per-asset trade ledger with average-cost P&L.
 *
 * Realized P&L uses the average-cost method: every unit sold is costed at the
 * average price paid for that coin. (FIFO would need a queue per lot; average
 * cost is what most exchange statements actually report, and it fits one query.)
 */
export function assetBreakdown(userId, prices = {}) {
  const rows = db
    .prepare(
      `SELECT
           t.coin_id,
           SUM(CASE WHEN t.type = 'buy'     THEN t.coin_amount ELSE 0 END)              AS bought_units,
           SUM(CASE WHEN t.type = 'buy'     THEN t.inr_paise   ELSE 0 END)              AS bought_paise,
           SUM(CASE WHEN t.type = 'sell'    THEN t.coin_amount ELSE 0 END)              AS sold_units,
           SUM(CASE WHEN t.type = 'sell'    THEN t.inr_paise   ELSE 0 END)              AS sold_paise,
           SUM(CASE WHEN t.type = 'swap'    THEN t.inr_paise   ELSE 0 END)              AS swapped_paise,
           SUM(t.fee_paise)                                                             AS fee_paise,
           COUNT(*)                                                                     AS trade_count,
           MIN(t.created_at)                                                            AS first_trade_at,
           MAX(t.created_at)                                                            AS last_trade_at
         FROM transactions t
        WHERE t.user_id = ? AND t.type IN ('buy', 'sell', 'swap')
        GROUP BY t.coin_id
        ORDER BY bought_paise DESC`
    )
    .all(userId);

  return rows.map((r) => {
    const avgBuyPaisePerUnit = r.bought_units > 0 ? r.bought_paise / r.bought_units : 0;
    const realizedPaise = r.sold_paise - r.sold_units * avgBuyPaisePerUnit;

    const remainingUnits = Math.max(0, r.bought_units - r.sold_units);
    const priceUsd = prices[r.coin_id];
    // Marked-to-market value must be in paise to match every other money
    // column in this function (units * USD * FX gives rupees, so x100).
    const marketPaise = priceUsd ? remainingUnits * priceUsd * USD_TO_INR * 100 : null;
    const costOfRemainder = remainingUnits * avgBuyPaisePerUnit;

    return {
      coinId: r.coin_id,
      tradeCount: r.trade_count,
      boughtUnits: r.bought_units,
      soldUnits: r.sold_units,
      remainingUnits,
      investedInr: toInr(r.bought_paise),
      recoveredInr: toInr(r.sold_paise),
      swappedInr: toInr(r.swapped_paise),
      feesInr: toInr(r.fee_paise),
      avgBuyPriceInr: avgBuyPaisePerUnit / 100,
      realizedPnlInr: realizedPaise / 100,
      unrealizedPnlInr: marketPaise === null ? null : (marketPaise - costOfRemainder) / 100,
      marketValueInr: marketPaise === null ? null : marketPaise / 100,
      firstTradeAt: r.first_trade_at,
      lastTradeAt: r.last_trade_at,
    };
  });
}

/** Daily buy/sell/upi volume for the last N days, grouped by calendar day. */
export function dailyFlow(userId, days = 30) {
  const rows = db
    .prepare(
      `SELECT
           date(t.created_at)                                                          AS day,
           SUM(CASE WHEN t.type = 'buy'  THEN t.inr_paise ELSE 0 END)                  AS buy_paise,
           SUM(CASE WHEN t.type = 'sell' THEN t.inr_paise ELSE 0 END)                  AS sell_paise,
           SUM(CASE WHEN t.type = 'upi'  THEN t.inr_paise ELSE 0 END)                  AS topup_paise,
           SUM(CASE WHEN t.type = 'swap' THEN t.inr_paise ELSE 0 END)                  AS swap_paise,
           SUM(t.fee_paise)                                                            AS fee_paise,
           COUNT(*)                                                                    AS events
         FROM transactions t
        WHERE t.user_id = ?
          AND date(t.created_at) >= date('now', ?)
        GROUP BY date(t.created_at)
        ORDER BY day ASC`
    )
    .all(userId, `-${days - 1} days`);

  return rows.map((r) => ({
    day: r.day,
    buy: toInr(r.buy_paise),
    sell: toInr(r.sell_paise),
    topup: toInr(r.topup_paise),
    swap: toInr(r.swap_paise),
    fees: toInr(r.fee_paise),
    events: r.events,
  }));
}

/**
 * How much of the trading was done by the algorithm versus by hand.
 * Answering "does your algo actually do anything?" is now a single query.
 */
export function sourceSplit(userId) {
  const rows = db
    .prepare(
      `SELECT
           source,
           COUNT(*)                            AS trades,
           SUM(CASE WHEN type = 'buy'  THEN inr_paise ELSE 0 END) AS buy_paise,
           SUM(CASE WHEN type = 'sell' THEN inr_paise ELSE 0 END) AS sell_paise,
           SUM(inr_paise)                      AS volume_paise
         FROM transactions
        WHERE user_id = ?
        GROUP BY source
        ORDER BY volume_paise DESC`
    )
    .all(userId);

  const totalPaise = rows.reduce((sum, r) => sum + r.volume_paise, 0) || 1;
  return rows.map((r) => ({
    source: r.source,
    trades: r.trades,
    volumeInr: toInr(r.volume_paise),
    sharePercent: (r.volume_paise / totalPaise) * 100,
  }));
}

/** Biggest individual trades, newest first. */
export function topTrades(userId, limit = 8) {
  const rows = db
    .prepare(
      `SELECT id, type, coin_id, to_coin_id, coin_amount, inr_paise, fee_paise, source, created_at
         FROM transactions
        WHERE user_id = ? AND type IN ('buy', 'sell', 'swap')
        ORDER BY inr_paise DESC
        LIMIT ?`
    )
    .all(userId, limit);
  return rows.map((r) => ({ ...r, inr: toInr(r.inr_paise), fee: toInr(r.fee_paise) }));
}

/** Repeat-buy detection: which coins the user keeps going back to. */
export function mostTradedCoins(userId, limit = 6) {
  const rows = db
    .prepare(
      `SELECT coin_id,
              COUNT(*)                     AS hits,
              COUNT(DISTINCT date(created_at)) AS active_days,
              SUM(inr_paise)               AS volume_paise
         FROM transactions
        WHERE user_id = ? AND type IN ('buy', 'sell', 'swap')
        GROUP BY coin_id
        HAVING hits >= 2
        ORDER BY hits DESC, volume_paise DESC
        LIMIT ?`
    )
    .all(userId, limit);
  return rows.map((r) => ({ ...r, volumeInr: toInr(r.volume_paise) }));
}

/** Lifetime wallet totals in one row. */
export function walletSummary(userId) {
  const row = db
    .prepare(
      `SELECT
           COALESCE(SUM(CASE WHEN type = 'upi'  THEN inr_paise ELSE 0 END), 0) AS funded_paise,
           COALESCE(SUM(CASE WHEN type = 'buy'  THEN inr_paise ELSE 0 END), 0) AS buy_paise,
           COALESCE(SUM(CASE WHEN type = 'sell' THEN inr_paise ELSE 0 END), 0) AS sell_paise,
           COALESCE(SUM(CASE WHEN type = 'swap' THEN inr_paise ELSE 0 END), 0) AS swap_paise,
           COALESCE(SUM(fee_paise), 0)                                          AS fee_paise,
           COUNT(*)                                                             AS event_count,
           MIN(created_at)                                                      AS first_at,
           MAX(created_at)                                                      AS last_at
         FROM transactions WHERE user_id = ?`
    )
    .get(userId);

  return {
    fundedInr: toInr(row.funded_paise),
    buyVolumeInr: toInr(row.buy_paise),
    sellVolumeInr: toInr(row.sell_paise),
    swapVolumeInr: toInr(row.swap_paise),
    feesInr: toInr(row.fee_paise),
    eventCount: row.event_count,
    firstActivityAt: row.first_at,
    lastActivityAt: row.last_at,
  };
}

/* ------------------------------------------------------------------ *
 * Saved backtest leaderboard
 * ------------------------------------------------------------------ */

export function saveBacktest(userId, result) {
  const res = db
    .prepare(
      `INSERT INTO backtests
        (user_id, strategy, coin_id, params_json, initial_paise, final_paise,
         total_return, win_rate, max_drawdown, sharpe_ratio, trade_count)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      userId,
      String(result.strategy),
      String(result.coinId),
      JSON.stringify(result.params ?? {}),
      toPaise(result.initialCapital),
      toPaise(result.finalCapital),
      Number(result.totalReturn),
      Number(result.winRate),
      Number(result.maxDrawdown),
      Number(result.sharpeRatio ?? 0),
      Number(result.totalTrades ?? 0)
    );
  return res.lastInsertRowid;
}

export function savedBacktests(userId, limit = 25) {
  const rows = db
    .prepare(
      `SELECT id, strategy, coin_id, params_json, initial_paise, final_paise,
              total_return, win_rate, max_drawdown, sharpe_ratio, trade_count, created_at
         FROM backtests
        WHERE user_id = ?
        ORDER BY created_at DESC
        LIMIT ?`
    )
    .all(userId, limit);
  return rows.map((r) => ({ ...r, params: safeParse(r.params_json), initialInr: toInr(r.initial_paise), finalInr: toInr(r.final_paise) }));
}

/** Aggregated verdict per strategy across every backtest this user has run. */
export function strategyLeaderboard(userId) {
  const rows = db
    .prepare(
      `SELECT strategy,
              COUNT(*)                        AS runs,
              AVG(total_return)               AS avg_return,
              MAX(total_return)               AS best_return,
              MIN(total_return)               AS worst_return,
              AVG(win_rate)                   AS avg_win_rate,
              AVG(max_drawdown)               AS avg_drawdown,
              AVG(sharpe_ratio)               AS avg_sharpe,
              SUM(trade_count)                AS total_trades
         FROM backtests
        WHERE user_id = ?
        GROUP BY strategy
        ORDER BY avg_sharpe DESC, avg_return DESC`
    )
    .all(userId);
  return rows;
}

export function deleteBacktest(userId, id) {
  const res = db.prepare('DELETE FROM backtests WHERE id = ? AND user_id = ?').run(id, userId);
  return res.changes === 1;
}

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/** Full analytics payload for one page load. */
export function analyticsSnapshot(userId, prices) {
  return {
    wallet: walletSummary(userId),
    assets: assetBreakdown(userId, prices),
    dailyFlow: dailyFlow(userId, 30),
    sources: sourceSplit(userId),
    topTrades: topTrades(userId),
    repeatCoins: mostTradedCoins(userId),
    leaderboard: strategyLeaderboard(userId),
  };
}
