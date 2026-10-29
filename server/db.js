/**
 * SQLite database layer.
 *
 * Uses node:sqlite (built into Node.js 22.5+), so there is no native
 * driver to compile and nothing extra to install.
 *
 * Money is stored as INTEGER paise (1 INR = 100 paise) rather than a
 * floating point number, so balances never drift from repeated addition.
 * Crypto quantities are REAL because fractional coins are inherent to the domain.
 */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';

const DATA_DIR = path.resolve(import.meta.dirname, 'data');
const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(DATA_DIR, 'algotrade.db');

mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

// WAL gives us concurrent reads (market polling) without blocking writes (trades).
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

/* ------------------------------------------------------------------ *
 * Schema
 * ------------------------------------------------------------------ */

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT    NOT NULL,
    email         TEXT    NOT NULL UNIQUE,
    initials      TEXT    NOT NULL,
    salt          TEXT    NOT NULL,
    password_hash TEXT    NOT NULL,
    wallet_address   TEXT,
    wallet_created_at TEXT,
    balance_paise INTEGER NOT NULL DEFAULT 0 CHECK (balance_paise >= 0),
    created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT    NOT NULL UNIQUE,
    created_at TEXT    NOT NULL DEFAULT (datetime('now')),
    expires_at TEXT    NOT NULL
  );

  CREATE TABLE IF NOT EXISTS holdings (
    user_id  INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    coin_id  TEXT    NOT NULL,
    amount   REAL    NOT NULL DEFAULT 0 CHECK (amount >= 0),
    updated_at TEXT  NOT NULL DEFAULT (datetime('now')),
    PRIMARY KEY (user_id, coin_id)
  );

  -- Every money movement in the system lands here: buys, sells, swaps and UPI top-ups.
  -- The analytics page is built entirely from this one table.
  CREATE TABLE IF NOT EXISTS transactions (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type           TEXT    NOT NULL CHECK (type IN ('buy', 'sell', 'swap', 'upi')),
    coin_id        TEXT    NOT NULL,
    to_coin_id     TEXT,
    coin_amount    REAL    NOT NULL,
    to_coin_amount REAL,
    inr_paise      INTEGER NOT NULL,
    fee_paise      INTEGER NOT NULL DEFAULT 0,
    price_usd      REAL,
    source         TEXT    NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'algo', 'checkout')),
    note           TEXT,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS orders (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    order_no    TEXT    NOT NULL UNIQUE,
    name        TEXT    NOT NULL,
    email       TEXT    NOT NULL,
    total_paise INTEGER NOT NULL,
    created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id    INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    coin_id     TEXT    NOT NULL,
    name        TEXT    NOT NULL,
    symbol      TEXT    NOT NULL,
    quantity    INTEGER NOT NULL,
    coin_amount REAL    NOT NULL,
    cost_paise  INTEGER NOT NULL
  );

  -- Live paper-trading sessions and their equity curves.
  CREATE TABLE IF NOT EXISTS algo_runs (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    strategy        TEXT    NOT NULL,
    coin_id         TEXT    NOT NULL,
    params_json     TEXT    NOT NULL,
    initial_paise   INTEGER NOT NULL,
    status          TEXT    NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'stopped')),
    trades          INTEGER NOT NULL DEFAULT 0,
    stop_reason     TEXT,
    started_at      TEXT    NOT NULL DEFAULT (datetime('now')),
    ended_at        TEXT
  );

  CREATE TABLE IF NOT EXISTS algo_equity (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    run_id      INTEGER NOT NULL REFERENCES algo_runs(id) ON DELETE CASCADE,
    equity_paise INTEGER NOT NULL,
    action      TEXT,
    recorded_at TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  -- Saved backtests: the metrics live in columns so SQL can rank them.
  CREATE TABLE IF NOT EXISTS backtests (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    strategy       TEXT    NOT NULL,
    coin_id        TEXT    NOT NULL,
    params_json    TEXT    NOT NULL,
    initial_paise  INTEGER NOT NULL,
    final_paise    INTEGER NOT NULL,
    total_return   REAL    NOT NULL,
    win_rate       REAL    NOT NULL,
    max_drawdown   REAL    NOT NULL,
    sharpe_ratio   REAL    NOT NULL,
    trade_count    INTEGER NOT NULL,
    created_at     TEXT    NOT NULL DEFAULT (datetime('now'))
  );

  -- Server-side market cache so CoinGecko is hit at most once per interval
  -- no matter how many browser tabs are open.
  CREATE TABLE IF NOT EXISTS market_cache (
    bucket      TEXT PRIMARY KEY,
    payload     TEXT NOT NULL,
    fetched_at  INTEGER NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_tx_user_time ON transactions (user_id, created_at DESC);
  CREATE INDEX IF NOT EXISTS idx_tx_user_type ON transactions (user_id, type);
  CREATE INDEX IF NOT EXISTS idx_tx_user_coin ON transactions (user_id, coin_id);
  CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions (expires_at);
  CREATE INDEX IF NOT EXISTS idx_equity_run ON algo_equity (run_id);
  CREATE INDEX IF NOT EXISTS idx_backtests_user ON backtests (user_id, created_at DESC);
`);

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

/** INR (float, from the UI) -> integer paise. */
export function toPaise(inr) {
  return Math.round(Number(inr) * 100);
}

/** Integer paise -> INR number for the UI. */
export function toInr(paise) {
  return (paise ?? 0) / 100;
}

/**
 * Run a function inside an IMMEDIATE transaction so a read-then-write
 * sequence (check balance, then debit) cannot interleave with another
 * request. Throws and rolls back on any error.
 */
export function transaction(fn) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    initials: row.initials,
    createdAt: row.created_at,
    walletAddress: row.wallet_address,
    walletCreatedAt: row.wallet_created_at,
    inrBalance: toInr(row.balance_paise),
  };
}

export function findUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email).trim().toLowerCase());
}

export function findUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id);
}

export function getHoldings(userId) {
  const rows = db
    .prepare('SELECT coin_id, amount FROM holdings WHERE user_id = ? AND amount > 0')
    .all(userId);
  const out = {};
  for (const r of rows) out[r.coin_id] = r.amount;
  return out;
}

export function addHolding(userId, coinId, amount) {
  db.prepare(
    `INSERT INTO holdings (user_id, coin_id, amount, updated_at)
     VALUES (?, ?, ?, datetime('now'))
     ON CONFLICT (user_id, coin_id)
     DO UPDATE SET amount = amount + excluded.amount, updated_at = excluded.updated_at`
  ).run(userId, coinId, amount);
}

/** Returns false when the debit was rejected (insufficient balance). */
export function debit(userId, paise) {
  const res = db
    .prepare(
      `UPDATE users
          SET balance_paise = balance_paise - ?
        WHERE id = ? AND balance_paise >= ?`
    )
    .run(paise, userId, paise);
  return res.changes === 1;
}

export function credit(userId, paise) {
  db.prepare('UPDATE users SET balance_paise = balance_paise + ? WHERE id = ?').run(paise, userId);
}

export function logTransaction(entry) {
  const res = db
    .prepare(
      `INSERT INTO transactions
        (user_id, type, coin_id, to_coin_id, coin_amount, to_coin_amount,
         inr_paise, fee_paise, price_usd, source, note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      entry.userId,
      entry.type,
      entry.coinId,
      entry.toCoinId ?? null,
      entry.coinAmount,
      entry.toCoinAmount ?? null,
      entry.inrPaise,
      entry.feePaise ?? 0,
      entry.priceUsd ?? null,
      entry.source ?? 'manual',
      entry.note ?? null
    );
  return res.lastInsertRowid;
}

export { DB_PATH };
