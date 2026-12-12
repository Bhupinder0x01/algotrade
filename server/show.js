#!/usr/bin/env node
/**
 * Database viewer for the viva.
 *
 *   node server/show.js            # everything
 *   node server/show.js tables     # table names + row counts
 *   node server/show.js schema     # CREATE TABLE statements
 *   node server/show.js users
 *   node server/show.js holdings
 *   node server/show.js tx         # transaction ledger with running balance
 *   node server/show.js pnl        # per-asset SQL aggregate
 *   node server/show.js daily      # daily flow aggregate
 *   node server/show.js sources    # manual vs algo aggregate
 *   node server/show.js backtests
 *   node server/show.js runs       # algo sessions + equity points
 *   node server/show.js cache      # market cache state
 *   node server/show.js sql "SELECT ..."   # run your own query live
 */
import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';

const DB_PATH = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.resolve(import.meta.dirname, 'data', 'algotrade.db');

const db = new DatabaseSync(DB_PATH, { readOnly: true });

const inr = (paise) => '₹' + ((paise ?? 0) / 100).toLocaleString('en-IN');

function table(title, rows, columns) {
  console.log(`\n=== ${title} ===`);
  if (!rows.length) {
    console.log('(no rows)');
    return;
  }
  const cols = columns ?? Object.keys(rows[0]);
  const widths = cols.map((c) => {
    const values = [c, ...rows.map((r) => String(r[c] ?? ''))];
    return Math.min(Math.max(...values.map((v) => v.length)), 34);
  });
  const line = (cells) => cells.map((c, i) => String(c ?? '').padEnd(widths[i])).join('  ');
  console.log(line(cols));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const r of rows) console.log(line(cols.map((c) => String(r[c] ?? ''))));
}

const commands = {
  tables() {
    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all();
    const out = names.map(({ name }) => ({
      table: name,
      rows: db.prepare(`SELECT COUNT(*) AS n FROM "${name}"`).get().n,
    }));
    table('Tables', out);
  },

  schema() {
    for (const t of db
      .prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
      .all()) {
      console.log(`\n-- ${t.name} --\n${t.sql}`);
    }
    console.log('\n-- indexes --');
    for (const i of db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND sql IS NOT NULL").all()) {
      console.log(`  ${i.name}  on ${i.tbl_name}`);
    }
  },

  users() {
    const rows = db
      .prepare(
        `SELECT id, name, email, initials, balance_paise, wallet_address, created_at
         FROM users ORDER BY id`
      )
      .all()
      .map((u) => ({ ...u, balance: inr(u.balance_paise) }));
    table('Users (password_hash is intentionally hidden)', rows, [
      'id', 'name', 'email', 'initials', 'balance', 'wallet_address', 'created_at',
    ]);
  },

  holdings() {
    const rows = db
      .prepare(
        `SELECT h.user_id, u.name, h.coin_id, h.amount, h.updated_at
           FROM holdings h JOIN users u ON u.id = h.user_id
          ORDER BY h.user_id, h.coin_id`
      )
      .all();
    table('Holdings', rows);
  },

  tx() {
    const rows = db
      .prepare(
        `SELECT t.id, t.type, t.coin_id, t.to_coin_id, t.coin_amount, t.inr_paise,
                t.fee_paise, t.source, t.created_at, u.name
           FROM transactions t JOIN users u ON u.id = t.user_id
          ORDER BY t.id`
      )
      .all();

    let running = 0;
    const out = rows.map((t) => {
      running += t.type === 'sell' ? t.inr_paise : -t.inr_paise;
      if (t.type === 'upi') running += 0; // upi already adds below
      return {
        id: t.id,
        type: t.type,
        coin: t.to_coin_id ? `${t.coin_id}->${t.to_coin_id}` : t.coin_id,
        qty: t.coin_amount.toFixed(8),
        inr: inr(t.inr_paise),
        via: t.source,
        at: t.created_at,
      };
    });

    table('Transaction ledger', out);

    // Show the audit: ledger vs stored balance, per user.
    const audit = db
      .prepare(
        `SELECT u.id, u.name, u.balance_paise,
                COALESCE(SUM(CASE WHEN t.type='upi'  THEN t.inr_paise
                                  WHEN t.type='sell' THEN t.inr_paise
                                  ELSE -t.inr_paise END), 0) AS derived_paise
           FROM users u LEFT JOIN transactions t ON t.user_id = u.id
          GROUP BY u.id`
      )
      .all()
      .map((r) => ({
        user: r.name,
        stored_balance: inr(r.balance_paise),
        derived_from_ledger: inr(r.derived_paise),
        match: r.balance_paise === r.derived_paise ? 'MATCH' : 'MISMATCH',
      }));
    table('Audit: stored balance vs derived from ledger', audit);
  },

  pnl() {
    const rows = db
      .prepare(
        `SELECT u.name, t.coin_id,
                COUNT(*) AS trades,
                SUM(CASE WHEN t.type='buy'  THEN t.coin_amount ELSE 0 END) AS bought,
                SUM(CASE WHEN t.type='sell' THEN t.coin_amount ELSE 0 END) AS sold,
                SUM(CASE WHEN t.type='buy'  THEN t.inr_paise   ELSE 0 END) AS invested_paise,
                SUM(CASE WHEN t.type='sell' THEN t.inr_paise   ELSE 0 END) AS recovered_paise
           FROM transactions t JOIN users u ON u.id = t.user_id
          WHERE t.type IN ('buy','sell','swap')
          GROUP BY t.user_id, t.coin_id
          ORDER BY invested_paise DESC`
      )
      .all()
      .map((r) => ({
        user: r.name,
        coin: r.coin_id,
        trades: r.trades,
        bought: r.bought.toFixed(6),
        sold: r.sold.toFixed(6),
        invested: inr(r.invested_paise),
        recovered: inr(r.recovered_paise),
      }));
    table('Per-asset aggregate (GROUP BY coin)', rows);
  },

  daily() {
    const rows = db
      .prepare(
        `SELECT date(created_at) AS day,
                SUM(CASE WHEN type='buy'  THEN inr_paise ELSE 0 END) AS buy_paise,
                SUM(CASE WHEN type='sell' THEN inr_paise ELSE 0 END) AS sell_paise,
                SUM(CASE WHEN type='upi'  THEN inr_paise ELSE 0 END) AS topup_paise,
                COUNT(*) AS events
           FROM transactions
          GROUP BY date(created_at)
          ORDER BY day`
      )
      .all()
      .map((r) => ({
        day: r.day,
        buy: inr(r.buy_paise),
        sell: inr(r.sell_paise),
        topup: inr(r.topup_paise),
        events: r.events,
      }));
    table('Daily aggregate (GROUP BY day)', rows);
  },

  sources() {
    const rows = db
      .prepare(
        `SELECT source, COUNT(*) AS trades, SUM(inr_paise) AS volume_paise
           FROM transactions
          GROUP BY source
          ORDER BY volume_paise DESC`
      )
      .all()
      .map((r) => ({
        source: r.source,
        trades: r.trades,
        volume: inr(r.volume_paise),
      }));
    table('Who traded: manual vs algo (GROUP BY source)', rows);
  },

  backtests() {
    const rows = db
      .prepare(
        `SELECT id, strategy, coin_id, initial_paise, final_paise, total_return,
                win_rate, max_drawdown, sharpe_ratio, trade_count, created_at
           FROM backtests ORDER BY sharpe_ratio DESC`
      )
      .all()
      .map((r) => ({
        strategy: r.strategy,
        coin: r.coin_id,
        capital: inr(r.initial_paise),
        final: inr(r.final_paise),
        return: r.total_return + '%',
        win: r.win_rate + '%',
        drawdown: r.max_drawdown + '%',
        sharpe: r.sharpe_ratio,
        trades: r.trade_count,
      }));
    table('Saved backtests (ordered by Sharpe)', rows);
  },

  runs() {
    const runs = db
      .prepare(
        `SELECT r.id, u.name, r.strategy, r.coin_id, r.initial_paise, r.status,
                r.trades, r.stop_reason, r.started_at, r.ended_at
           FROM algo_runs r JOIN users u ON u.id = r.user_id
          ORDER BY r.id`
      )
      .all()
      .map((r) => ({
        id: r.id,
        user: r.name,
        strategy: r.strategy,
        coin: r.coin_id,
        capital: inr(r.initial_paise),
        status: r.status,
        trades: r.trades,
        stop: r.stop_reason ?? '',
      }));
    table('Algo trading sessions', runs);

    const eq = db
      .prepare(
        `SELECT run_id, COUNT(*) AS points, MIN(equity_paise) AS min_paise, MAX(equity_paise) AS max_paise
           FROM algo_equity GROUP BY run_id ORDER BY run_id`
      )
      .all()
      .map((r) => ({
        run_id: r.run_id,
        equity_points: r.points,
        min_equity: inr(r.min_paise),
        max_equity: inr(r.max_paise),
      }));
    table('Equity curve points per run', eq);
  },

  cache() {
    const rows = db
      .prepare(
        `SELECT bucket, length(payload) AS payload_bytes,
                (strftime('%s','now') * 1000 - fetched_at) / 1000 AS age_seconds
           FROM market_cache ORDER BY bucket`
      )
      .all();
    table('Market cache (one shared copy for every browser tab)', rows);
  },
};

const arg = process.argv[2] ?? 'tables';

if (arg === 'sql') {
  const query = process.argv.slice(3).join(' ');
  if (!query) {
    console.error('Usage: node server/show.js sql "SELECT ..."');
    process.exit(1);
  }
  const rows = db.prepare(query).all();
  table(query, rows);
  process.exit(0);
}

console.log(`Database: ${DB_PATH}`);

if (!commands[arg]) {
  console.error(`Unknown view "${arg}". Available: ${Object.keys(commands).join(', ')}, sql`);
  process.exit(1);
}

commands[arg]();
console.log();
