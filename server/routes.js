/**
 * HTTP routes.
 *
 * Auth is cookie-based; everything under /api (except auth and market reads)
 * requires a valid session cookie. Handlers stay thin and delegate to services
 * so the SQL logic lives in exactly one place and is directly testable.
 */
import { Router } from 'express';
import {
  db,
  transaction,
  publicUser,
  findUserByEmail,
  findUserById,
  getHoldings,
  toInr,
  toPaise,
} from './db.js';
import {
  generateSalt,
  hashPassword,
  verifyPassword,
  createSession,
  resolveSession,
  destroySession,
  readSessionCookie,
  setSessionCookie,
  clearSessionCookie,
  rateLimitMiddleware,
} from './auth.js';
import {
  buyCoin,
  sellCoin,
  swapCoin,
  payViaUpi,
  placeOrder,
  listOrders,
  CONFIG,
  ApiError,
} from './services/tradeService.js';
import {
  analyticsSnapshot,
  savedBacktests,
  saveBacktest,
  deleteBacktest,
  strategyLeaderboard,
} from './services/analyticsService.js';
import { getMarketCoins, getSimplePrice, getOhlc, getMarketChart } from './services/marketService.js';

export const router = Router();

const authLimit = rateLimitMiddleware({ windowMs: 15 * 60_000, max: 40 });

function initials(name) {
  return String(name)
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? '')
    .join('');
}

/** Attach req.user from the session cookie, or 401. */
function requireAuth(req, res, next) {
  const row = resolveSession(db, readSessionCookie(req));
  if (!row) return res.status(401).json({ error: 'You need to log in.' });
  req.user = row;
  next();
}

/** Wrap async handlers so rejections become 500s instead of hanging requests. */
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

/* ------------------------------------------------------------------ *
 * Health + config
 * ------------------------------------------------------------------ */

router.get('/health', (req, res) => {
  const counts = db
    .prepare(
      `SELECT
        (SELECT COUNT(*) FROM users)          AS users,
        (SELECT COUNT(*) FROM transactions)   AS transactions,
        (SELECT COUNT(*) FROM holdings)       AS holdings,
        (SELECT COUNT(*) FROM backtests)      AS backtests,
        (SELECT COUNT(*) FROM algo_runs)      AS algo_runs`
    )
    .get();
  res.json({ ok: true, db: 'sqlite', engine: 'node:sqlite', counts });
});

router.get('/config', (req, res) => {
  res.json({
    usdToInr: CONFIG.USD_TO_INR,
    minOrderInr: CONFIG.MIN_ORDER_INR,
    swapFeeRate: CONFIG.FEE_RATE,
  });
});

/* ------------------------------------------------------------------ *
 * Auth
 * ------------------------------------------------------------------ */

router.post(
  '/auth/signup',
  authLimit,
  wrap(async (req, res) => {
    const { name, email, password } = req.body ?? {};
    const normalizedEmail = String(email || '').trim().toLowerCase();

    if (!name || !normalizedEmail || !password) throw new ApiError(400, 'Name, email and password are required.');
    if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters.');
    if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      throw new ApiError(400, 'Password needs at least one letter and one number.');
    }

    if (findUserByEmail(normalizedEmail)) throw new ApiError(409, 'An account with this email already exists.');

    const user = transaction(() => {
      const salt = generateSalt();
      const hash = hashPassword(password, salt);
      const result = db
        .prepare('INSERT INTO users (name, email, initials, salt, password_hash) VALUES (?, ?, ?, ?, ?)')
        .run(String(name).trim(), normalizedEmail, initials(name), salt, hash);
      return findUserById(result.lastInsertRowid);
    });

    const session = createSession(db, user.id, true);
    setSessionCookie(res, session.token, session.maxAgeMs);
    res.status(201).json({ user: publicUser(user) });
  })
);

router.post(
  '/auth/login',
  authLimit,
  wrap(async (req, res) => {
    const { email, password, remember } = req.body ?? {};
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const user = findUserByEmail(normalizedEmail);

    // Same message for unknown email and wrong password: do not leak which accounts exist.
    if (!user || !verifyPassword(String(password || ''), user.salt, user.password_hash)) {
      throw new ApiError(401, 'Incorrect email or password.');
    }

    const session = createSession(db, user.id, !!remember);
    setSessionCookie(res, session.token, session.maxAgeMs);
    res.json({ user: publicUser(user), holdings: getHoldings(user.id) });
  })
);

router.post('/auth/logout', (req, res) => {
  destroySession(db, readSessionCookie(req));
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/auth/session', (req, res) => {
  const row = resolveSession(db, readSessionCookie(req));
  if (!row) return res.status(401).json({ error: 'No active session.' });
  res.json({ user: publicUser(row), holdings: getHoldings(row.id) });
});

/* ------------------------------------------------------------------ *
 * Wallet / holdings
 * ------------------------------------------------------------------ */

router.get('/holdings', requireAuth, (req, res) => {
  res.json({ holdings: getHoldings(req.user.id), user: publicUser(req.user) });
});

router.post('/wallet/create', requireAuth, (req, res) => {
  if (!req.user.wallet_address) {
    const address = '0x' + Array.from(new Uint8Array(20), () => Math.floor(Math.random() * 256).toString(16).padStart(2, '0')).join('');
    db.prepare("UPDATE users SET wallet_address = ?, wallet_created_at = datetime('now') WHERE id = ?").run(address, req.user.id);
  }
  res.json({ user: publicUser(findUserById(req.user.id)) });
});

router.post('/wallet/upi', requireAuth, (req, res) => {
  const { upiId, amount } = req.body ?? {};
  res.json({ user: payViaUpi(req.user.id, { upiId, amountInr: amount }) });
});

/* ------------------------------------------------------------------ *
 * Trades
 * ------------------------------------------------------------------ */

router.post('/trade/buy', requireAuth, (req, res) => {
  const { coinId, priceUsd, amount, source } = req.body ?? {};
  res.json(buyCoin(req.user.id, { coinId, priceUsd, amountInr: amount, source }));
});

router.post('/trade/sell', requireAuth, (req, res) => {
  const { coinId, priceUsd, amount, coinUnits, source } = req.body ?? {};
  res.json(sellCoin(req.user.id, { coinId, priceUsd, amountInr: amount, coinUnits, source }));
});

router.post('/trade/swap', requireAuth, (req, res) => {
  const { fromCoinId, toCoinId, fromAmount, fromPriceUsd, toPriceUsd } = req.body ?? {};
  res.json(swapCoin(req.user.id, { fromCoinId, toCoinId, fromAmount, fromPriceUsd, toPriceUsd }));
});

router.post('/orders', requireAuth, (req, res) => {
  const { name, email, items } = req.body ?? {};
  res.status(201).json(placeOrder(req.user.id, { name, email, items }));
});

router.get('/orders', requireAuth, (req, res) => {
  res.json({ orders: listOrders(req.user.id) });
});

/* ------------------------------------------------------------------ *
 * Market data (proxied + cached)
 * ------------------------------------------------------------------ */

router.get(
  '/market/coins',
  wrap(async (req, res) => {
    const perPage = Number(req.query.perPage) || 100;
    const { coins, cachedAt, fromCache, stale } = await getMarketCoins(perPage);
    res.json({ coins, cachedAt, fromCache, stale });
  })
);

router.get(
  '/market/price',
  wrap(async (req, res) => {
    const { prices, cachedAt, fromCache } = await getSimplePrice(req.query.ids ?? '');
    res.json({ prices, cachedAt, fromCache });
  })
);

router.get(
  '/market/ohlc',
  wrap(async (req, res) => {
    const { candles, cachedAt, fromCache } = await getOhlc(req.query.coinId, req.query.days);
    res.json({ candles, cachedAt, fromCache });
  })
);

router.get(
  '/market/chart',
  wrap(async (req, res) => {
    const { timestamps, prices, volumes, cachedAt, fromCache } = await getMarketChart(req.query.coinId, req.query.days);
    res.json({ timestamps, prices, volumes, cachedAt, fromCache });
  })
);

/* ------------------------------------------------------------------ *
 * Activity feed (dashboard "recent activity" list)
 * Read straight out of the transactions table, shaped to match what
 * ActivityFeed.jsx already renders: buy / sell / swap / upi entries.
 * ------------------------------------------------------------------ */

router.get('/activity', requireAuth, (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 25, 100);
  const rows = db
    .prepare(
      `SELECT id, type, coin_id, to_coin_id, coin_amount, to_coin_amount,
              inr_paise, fee_paise, source, note, created_at
         FROM transactions
        WHERE user_id = ?
        ORDER BY id DESC
        LIMIT ?`
    )
    .all(req.user.id, limit);

  res.json({
    activity: rows.map((r) => ({
      id: String(r.id),
      type: r.type,
      date: toIso(r.created_at),
      source: r.source,
      coinId: r.coin_id,
      fromCoinId: r.coin_id,
      toCoinId: r.to_coin_id,
      amount: r.coin_amount,
      coinAmount: r.coin_amount,
      toAmount: r.to_coin_amount,
      fromAmount: r.coin_amount,
      costInInr: toInr(r.inr_paise),
      creditInr: toInr(r.inr_paise),
      amountInr: toInr(r.inr_paise),
      upiId: r.note,
    })),
  });
});

/* ------------------------------------------------------------------ *
 * Analytics — SQL aggregates powering the new Analytics page
 * ------------------------------------------------------------------ */

router.get(
  '/analytics',
  requireAuth,
  wrap(async (req, res) => {
    // Live prices are needed to value unrealized positions; reuse the cached market list.
    let prices = {};
    try {
      const { coins } = await getMarketCoins(100);
      for (const c of coins) prices[c.id] = c.price;
    } catch (err) {
      // Analytics still works without live marks, but say why they are missing.
      console.error('[analytics] live prices unavailable:', err.message);
    }
    res.json({ ...analyticsSnapshot(req.user.id, prices), user: publicUser(req.user) });
  })
);

router.get('/analytics/backtests', requireAuth, (req, res) => {
  res.json({ backtests: savedBacktests(req.user.id) });
});

router.post('/analytics/backtests', requireAuth, (req, res) => {
  const id = saveBacktest(req.user.id, req.body ?? {});
  res.status(201).json({ id });
});

router.delete('/analytics/backtests/:id', requireAuth, (req, res) => {
  const removed = deleteBacktest(req.user.id, Number(req.params.id));
  if (!removed) throw new ApiError(404, 'Backtest not found.');
  res.json({ ok: true });
});

router.get('/analytics/leaderboard', requireAuth, (req, res) => {
  res.json({ leaderboard: strategyLeaderboard(req.user.id) });
});

/* ------------------------------------------------------------------ *
 * Algo paper-trading runs (persisted)
 * ------------------------------------------------------------------ */

router.post('/algo/runs', requireAuth, (req, res) => {
  const { strategy, coinId, params, capitalInr } = req.body ?? {};
  const capital = toPaise(Number(capitalInr));
  if (!capital || capital <= 0) throw new ApiError(400, 'Enter an allocation amount.');

  const res2 = db
    .prepare('INSERT INTO algo_runs (user_id, strategy, coin_id, params_json, initial_paise) VALUES (?, ?, ?, ?, ?)')
    .run(req.user.id, String(strategy), String(coinId), JSON.stringify(params ?? {}), capital);

  res.status(201).json({ runId: Number(res2.lastInsertRowid) });
});

/**
 * Execute one engine step. The trade and the equity point are written in the
 * same transaction, so a failed trade never leaves a phantom equity bar.
 * The buy/sell itself reuses the normal trade service, which means an algo
 * order moves the real wallet, holdings and activity exactly like a manual one.
 */
router.post('/algo/runs/:id/step', requireAuth, (req, res) => {
  const run = db.prepare('SELECT * FROM algo_runs WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!run) throw new ApiError(404, 'Trading session not found.');
  if (run.status !== 'running') throw new ApiError(409, 'Trading session is already stopped.');

  const { action, priceUsd, amountInr, coinUnits, equityInr, reason } = req.body ?? {};

  // buyCoin/sellCoin each run in their own SQLite transaction. If the trade is
  // rejected it throws here, so no equity point is recorded for a trade that
  // never happened.
  let trade = null;
  if (action === 'buy') {
    trade = buyCoin(req.user.id, { coinId: run.coin_id, priceUsd, amountInr, source: 'algo' });
  } else if (action === 'sell') {
    trade = sellCoin(req.user.id, { coinId: run.coin_id, priceUsd, coinUnits, source: 'algo' });
  }

  db.prepare('INSERT INTO algo_equity (run_id, equity_paise, action) VALUES (?, ?, ?)').run(
    run.id,
    toPaise(equityInr ?? 0),
    trade ? action : reason ?? null
  );
  if (trade) db.prepare('UPDATE algo_runs SET trades = trades + 1 WHERE id = ?').run(run.id);

  res.json({
    traded: !!trade,
    coinAmount: trade?.coinAmount ?? null,
    user: publicUser(findUserById(req.user.id)),
    holdings: trade?.holdings ?? getHoldings(req.user.id),
  });
});

router.post('/algo/runs/:id/stop', requireAuth, (req, res) => {
  const run = db.prepare('SELECT * FROM algo_runs WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.user.id);
  if (!run) throw new ApiError(404, 'Trading session not found.');
  db.prepare("UPDATE algo_runs SET status = 'stopped', ended_at = datetime('now'), stop_reason = ? WHERE id = ?").run(
    String(req.body?.stopReason ?? 'manual'),
    run.id
  );
  res.json({ ok: true });
});

router.get('/algo/runs', requireAuth, (req, res) => {
  const rows = db
    .prepare(
      `SELECT id, strategy, coin_id, params_json, initial_paise, status, trades, stop_reason, started_at, ended_at
         FROM algo_runs WHERE user_id = ? ORDER BY id DESC LIMIT ?`
    )
    .all(req.user.id, Math.min(Number(req.query.limit) || 20, 100));
  res.json({
    runs: rows.map((r) => ({
      ...r,
      params: safeParse(r.params_json),
      initialInr: toInr(r.initial_paise),
    })),
  });
});

function safeParse(text) {
  try {
    return JSON.parse(text);
  } catch {
    return {};
  }
}

/**
 * SQLite stores datetime('now') as 'YYYY-MM-DD HH:MM:SS' in UTC.
 * The frontend does new Date(...) and renders "3m ago", so convert to ISO.
 */
function toIso(value) {
  if (!value) return null;
  if (typeof value !== 'string') return value;
  if (value.includes('T')) return value;
  return `${value.replace(' ', 'T')}Z`;
}
