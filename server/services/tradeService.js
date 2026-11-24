/**
 * Trading operations.
 *
 * Every operation runs inside a single SQLite IMMEDIATE transaction, so a
 * balance check and the debit that follows it cannot interleave with a
 * concurrent request. The old localStorage implementation read a JSON blob,
 * mutated it and wrote it back, which loses updates if two tabs trade at once.
 *
 * Prices are supplied by the caller (the browser) but the coin quantity is
 * recomputed server-side from the trusted USD price and the configured FX
 * rate, so the client cannot claim more coins than the rupees it spent.
 */
import {
  db,
  transaction,
  debit,
  credit,
  addHolding,
  getHoldings,
  logTransaction,
  publicUser,
  findUserById,
  toPaise,
  toInr,
} from '../db.js';

const USD_TO_INR = Number(process.env.VITE_USD_TO_INR_RATE) || 83;
const MIN_ORDER_INR = Number(process.env.VITE_MIN_ORDER_INR) || 100;
const FEE_RATE = Number(process.env.VITE_SWAP_FEE_RATE) || 0.015;

export const CONFIG = { USD_TO_INR, MIN_ORDER_INR, FEE_RATE };

class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function requireNumber(value, label) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) throw new ApiError(400, `Enter a valid ${label}.`);
  return n;
}

function requireCoinId(coinId) {
  if (typeof coinId !== 'string' || !/^[a-z0-9-]{1,64}$/i.test(coinId)) {
    throw new ApiError(400, 'Unknown asset.');
  }
  return coinId;
}

/**
 * Convert a rupee amount into coin units using the USD price, so the whole
 * app keeps its existing "type a rupee amount" UX while quantities stay exact.
 */
export function inrToCoinUnits(amountInr, priceUsd) {
  return Number((amountInr / (priceUsd * USD_TO_INR)).toFixed(10));
}

/* ------------------------------------------------------------------ *
 * Wallet top-up (simulated UPI)
 * ------------------------------------------------------------------ */

const UPI_ID_RE = /^[\w.-]{2,64}@[\w.-]{2,32}$/;

export function payViaUpi(userId, { upiId, amountInr }) {
  if (!UPI_ID_RE.test(String(upiId || ''))) throw new ApiError(400, 'Enter a valid UPI ID, like name@bank.');
  const amount = requireNumber(amountInr, 'amount');
  if (amount > 500000) throw new ApiError(400, 'Single top-up is limited to 5,00,000.');
  const paise = toPaise(amount);

  return transaction(() => {
    credit(userId, paise);
    logTransaction({
      userId,
      type: 'upi',
      coinId: 'INR',
      coinAmount: 0,
      inrPaise: paise,
      source: 'manual',
      note: upiId,
    });
    return publicUser(findUserById(userId));
  });
}

/* ------------------------------------------------------------------ *
 * Buy
 * ------------------------------------------------------------------ */

export function buyCoin(userId, { coinId, priceUsd, amountInr, source = 'manual' }) {
  const coin = requireCoinId(coinId);
  const price = requireNumber(priceUsd, 'price');
  const amount = requireNumber(amountInr, 'amount');
  if (amount < MIN_ORDER_INR) throw new ApiError(400, `Minimum order is ${MIN_ORDER_INR}.`);
  const paise = toPaise(amount);
  const units = inrToCoinUnits(amount, price);
  if (units <= 0) throw new ApiError(400, 'Amount too small to buy any of this asset.');

  return transaction(() => {
    if (!debit(userId, paise)) throw new ApiError(409, 'Insufficient balance. Add money via UPI first.');
    addHolding(userId, coin, units);
    logTransaction({
      userId,
      type: 'buy',
      coinId: coin,
      coinAmount: units,
      inrPaise: paise,
      priceUsd: price,
      source,
    });
    return { ...publicUser(findUserById(userId)), holdings: getHoldings(userId), coinAmount: units };
  });
}

/* ------------------------------------------------------------------ *
 * Sell
 * ------------------------------------------------------------------ */

export function sellCoin(userId, { coinId, priceUsd, amountInr, coinUnits, source = 'manual' }) {
  const coin = requireCoinId(coinId);
  const price = requireNumber(priceUsd, 'price');

  // Callers may specify either a rupee amount or an explicit coin quantity
  // (the algo engine and the Payments page work in coin units).
  let units;
  let paise;
  if (coinUnits !== undefined && coinUnits !== null && coinUnits !== '') {
    units = requireNumber(coinUnits, 'quantity');
    paise = toPaise(units * price * USD_TO_INR);
  } else {
    const amount = requireNumber(amountInr, 'amount');
    paise = toPaise(amount);
    units = inrToCoinUnits(amount, price);
  }

  return transaction(() => {
    const held = db.prepare('SELECT amount FROM holdings WHERE user_id = ? AND coin_id = ?').get(userId, coin);
    if (!held || held.amount < units - 1e-12) {
      throw new ApiError(409, 'You do not hold enough of this asset to sell.');
    }
    db.prepare(
      `UPDATE holdings
          SET amount = MAX(0, amount - ?), updated_at = datetime('now')
        WHERE user_id = ? AND coin_id = ?`
    ).run(units, userId, coin);
    credit(userId, paise);
    logTransaction({
      userId,
      type: 'sell',
      coinId: coin,
      coinAmount: units,
      inrPaise: paise,
      priceUsd: price,
      source,
    });
    return { ...publicUser(findUserById(userId)), holdings: getHoldings(userId), coinAmount: units, creditInr: toInr(paise) };
  });
}

/* ------------------------------------------------------------------ *
 * Swap (fee charged in coin units, matching the existing SwapPanel maths)
 * ------------------------------------------------------------------ */

export function swapCoin(userId, { fromCoinId, toCoinId, fromAmount, fromPriceUsd, toPriceUsd }) {
  const from = requireCoinId(fromCoinId);
  const to = requireCoinId(toCoinId);
  if (from === to) throw new ApiError(400, 'Choose two different assets to swap.');

  const units = requireNumber(fromAmount, 'amount');
  const fromPrice = requireNumber(fromPriceUsd, 'price');
  const toPrice = requireNumber(toPriceUsd, 'price');

  const grossInr = units * fromPrice * USD_TO_INR;
  const feePaise = toPaise(grossInr * FEE_RATE);
  const netInr = grossInr - toInr(feePaise);
  const toUnits = Number((netInr / (toPrice * USD_TO_INR)).toFixed(10));

  return transaction(() => {
    const held = db.prepare('SELECT amount FROM holdings WHERE user_id = ? AND coin_id = ?').get(userId, from);
    if (!held || held.amount < units - 1e-12) throw new ApiError(409, 'Insufficient balance for this swap.');

    db.prepare(
      `UPDATE holdings SET amount = MAX(0, amount - ?), updated_at = datetime('now')
        WHERE user_id = ? AND coin_id = ?`
    ).run(units, userId, from);
    addHolding(userId, to, toUnits);
    logTransaction({
      userId,
      type: 'swap',
      coinId: from,
      toCoinId: to,
      coinAmount: units,
      toCoinAmount: toUnits,
      inrPaise: toPaise(grossInr),
      feePaise,
      priceUsd: fromPrice,
    });
    return { ...publicUser(findUserById(userId)), holdings: getHoldings(userId), fromAmount: units, toAmount: toUnits, feeInr: toInr(feePaise) };
  });
}

/* ------------------------------------------------------------------ *
 * Orders (checkout)
 * ------------------------------------------------------------------ */

export function placeOrder(userId, { name, email, items }) {
  if (!Array.isArray(items) || items.length === 0) throw new ApiError(400, 'Your cart is empty.');
  if (items.length > 50) throw new ApiError(400, 'Too many line items in one order.');

  return transaction(() => {
    const orderNo = `ORD-${Date.now().toString(36).toUpperCase()}`;
    let totalPaise = 0;
    const bought = [];

    for (const item of items) {
      const coin = requireCoinId(item.coinId);
      const price = requireNumber(item.priceUsd, 'price');
      const costPaise = toPaise(requireNumber(item.unitInr, 'unit price')) * Math.max(1, Math.floor(item.quantity || 1));
      const units = inrToCoinUnits(toInr(costPaise), price);

      if (!debit(userId, costPaise)) throw new ApiError(409, 'Insufficient balance. Add money via UPI first.');
      addHolding(userId, coin, units);
      logTransaction({
        userId,
        type: 'buy',
        coinId: coin,
        coinAmount: units,
        inrPaise: costPaise,
        priceUsd: price,
        source: 'checkout',
        note: orderNo,
      });

      totalPaise += costPaise;
      bought.push({
        coinId: coin,
        name: String(item.name || coin),
        symbol: String(item.symbol || coin).toUpperCase(),
        quantity: Math.max(1, Math.floor(item.quantity || 1)),
        coinAmount: units,
        costPaise,
      });
    }

    const orderRes = db
      .prepare('INSERT INTO orders (user_id, order_no, name, email, total_paise) VALUES (?, ?, ?, ?, ?)')
      .run(userId, orderNo, String(name).trim(), String(email).trim().toLowerCase(), totalPaise);

    const insertItem = db.prepare(
      'INSERT INTO order_items (order_id, coin_id, name, symbol, quantity, coin_amount, cost_paise) VALUES (?, ?, ?, ?, ?, ?, ?)'
    );
    for (const item of bought) {
      insertItem.run(orderRes.lastInsertRowid, item.coinId, item.name, item.symbol, item.quantity, item.coinAmount, item.costPaise);
    }

    return {
      orderId: orderNo,
      total: toInr(totalPaise),
      // id is added so the summary page can key the rows.
      items: bought.map((i, index) => ({ id: `${orderNo}-${index + 1}`, ...i, cost: toInr(i.costPaise) })),
      user: publicUser(findUserById(userId)),
      holdings: getHoldings(userId),
    };
  });
}

export function listOrders(userId, limit = 20) {
  const orders = db
    .prepare('SELECT order_no, name, email, total_paise, created_at FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT ?')
    .all(userId, limit);
  const itemStmt = db.prepare('SELECT coin_id, name, symbol, quantity, coin_amount, cost_paise FROM order_items WHERE order_id = ?');
  const ids = db.prepare('SELECT id FROM orders WHERE user_id = ? ORDER BY id DESC LIMIT ?').all(userId, limit);
  return orders.map((o, i) => ({
    ...o,
    total: toInr(o.total_paise),
    items: itemStmt.all(ids[i].id).map((it) => ({ ...it, cost: toInr(it.cost_paise) })),
  }));
}

export { ApiError, getHoldings };
