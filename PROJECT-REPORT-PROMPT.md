# Project Report Prompt Pack — AlgoTrade (for Google Gemini)

**How to use:** Gemini has no access to your repository. So every prompt below must be
preceded by **STEP 0 — paste the Ground-Truth Context Block**. Then paste the prompt you want.

Order that works best:
1. Paste Context Block → ask **Prompt A** (full report) → then **Prompt B** (database deep-dive) → then **Prompt C** (diagram pack only).
2. Even better: also **upload these 3 files to Gemini** and add "use the uploaded files as the source of truth":
   `server/db.js`, `server/services/analyticsService.js`, `server/routes.js`.

Tip: in Gemini, ask for the report as an **Artifacts / HTML canvas page** to get the visual version,
and Mermaid code blocks render as diagrams in Gemini Canvas.

---

## STEP 0 — Ground-Truth Context Block (paste first, every time)

````text
PROJECT: AlgoTrade v2.1.0 — algorithmic crypto-trading dashboard (INR/UPI themed), React SPA + Express + SQLite.
It is an academic submission; simulated money only (no real exchange, no real payments).

TECH STACK (runtime deps are only these 6: express, react, react-dom, react-router-dom, @reduxjs/toolkit, react-redux)
- Frontend: React 18 (JSX + hooks), React Router v6 (nested routes, lazy()/Suspense code splitting)
- State: Redux Toolkit = cart only; Context API = auth; custom hooks = market data + activity feed
- Build: Vite 5, @vitejs/plugin-react, ES2020 target, manualChunks {vendor, router, redux}
- Styling: vanilla CSS + CSS custom properties, dark theme (src/styles/*.css)
- Charts: hand-written SVG components only — ZERO chart libraries
- Backend: Express 5, pure ESM, no ORM, no cookie-parser, no dotenv
- Database: SQLite through Node's BUILT-IN node:sqlite (class DatabaseSync). Node >= 22.5 required.
  PRAGMA journal_mode = WAL;  PRAGMA foreign_keys = ON;  file: server/data/algotrade.db
- Auth: node:crypto scryptSync (keylen 64, per-user 16-byte random salt), timingSafeEqual verify;
  session = 32 random bytes token, stored ONLY as SHA-256 hash in DB, sent as HttpOnly SameSite=Lax cookie
  'algotrade_session'; 24h lifetime, 30 days when remember-me; custom cookie read/write helpers
- Rate limiting: custom in-memory fixed-window per (method+path+ip), 40 requests / 15 min on /auth/* and /auth/login
- Market data: CoinGecko public API, PROXIED + CACHED by the server; TTL 30s markets / 5s simple price;
  10s AbortController timeout, 3 attempts, exponential backoff 500/1000ms, honours HTTP 429 retry-after,
  serves STALE cached payload when upstream fails

MONEY MODEL (critical design decision)
- All INR amounts stored as INTEGER PAISE (1 INR = 100 paise) so repeated arithmetic never drifts.
- Crypto quantities stored as REAL because fractional coins are inherent to the domain.
- USD->INR conversion uses VITE_USD_TO_INR_RATE (default 83).
- Every trade (buy/sell/swap/upi/checkout) runs in one SQLite BEGIN IMMEDIATE ... COMMIT / ROLLBACK transaction.
- Balance check + debit are a SINGLE conditional statement:
    UPDATE users SET balance_paise = balance_paise - ? WHERE id = ? AND balance_paise >= ?
  and the code checks res.changes === 1. The database itself enforces no-overdraft; no JS "if" guard.
- users.balance_paise has CHECK (balance_paise >= 0); holdings.amount has CHECK (amount >= 0).

DATABASE (10 tables + 6 indexes; current row counts: 2 users, 7 sessions, 3 holdings, 11 transactions,
0 orders, 0 order_items, 4 algo_runs, 6 algo_equity, 2 backtests, 2 market_cache)

users(id INTEGER PK AUTOINCREMENT, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, initials TEXT NOT NULL,
      salt TEXT NOT NULL, password_hash TEXT NOT NULL, wallet_address TEXT, wallet_created_at TEXT,
      balance_paise INTEGER NOT NULL DEFAULT 0 CHECK(>=0), created_at TEXT DEFAULT datetime('now'))

sessions(id INTEGER PK AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
         token_hash TEXT NOT NULL UNIQUE, created_at TEXT DEFAULT datetime('now'), expires_at TEXT NOT NULL)

holdings(user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, coin_id TEXT NOT NULL,
         amount REAL NOT NULL DEFAULT 0 CHECK(>=0), updated_at TEXT DEFAULT datetime('now'),
         PRIMARY KEY (user_id, coin_id))
   -- upserted: INSERT ... ON CONFLICT (user_id, coin_id) DO UPDATE SET amount = amount + excluded.amount

transactions(id INTEGER PK AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
             type TEXT NOT NULL CHECK(type IN ('buy','sell','swap','upi')), coin_id TEXT NOT NULL,
             to_coin_id TEXT, coin_amount REAL NOT NULL, to_coin_amount REAL, inr_paise INTEGER NOT NULL,
             fee_paise INTEGER NOT NULL DEFAULT 0, price_usd REAL,
             source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('manual','algo','checkout')),
             note TEXT, created_at TEXT DEFAULT datetime('now'))
   -- THE LEDGER: every money movement in the app lands here; the whole Analytics page is built from this one table

orders(id INTEGER PK AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
       order_no TEXT NOT NULL UNIQUE /* format ORD-<base36 timestamp> */, name TEXT NOT NULL, email TEXT NOT NULL,
       total_paise INTEGER NOT NULL, created_at TEXT DEFAULT datetime('now'))

order_items(id INTEGER PK AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
            coin_id TEXT NOT NULL, name TEXT NOT NULL, symbol TEXT NOT NULL, quantity INTEGER NOT NULL,
            coin_amount REAL NOT NULL, cost_paise INTEGER NOT NULL)

algo_runs(id INTEGER PK AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          strategy TEXT NOT NULL, coin_id TEXT NOT NULL, params_json TEXT NOT NULL,
          initial_paise INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'running' CHECK(status IN ('running','stopped')),
          trades INTEGER NOT NULL DEFAULT 0, stop_reason TEXT, started_at TEXT DEFAULT datetime('now'), ended_at TEXT)

algo_equity(id INTEGER PK AUTOINCREMENT, run_id INTEGER NOT NULL REFERENCES algo_runs(id) ON DELETE CASCADE,
            equity_paise INTEGER NOT NULL, action TEXT, recorded_at TEXT DEFAULT datetime('now'))

backtests(id INTEGER PK AUTOINCREMENT, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          strategy TEXT NOT NULL, coin_id TEXT NOT NULL, params_json TEXT NOT NULL, initial_paise INTEGER NOT NULL,
          final_paise INTEGER NOT NULL, total_return REAL NOT NULL, win_rate REAL NOT NULL, max_drawdown REAL NOT NULL,
          sharpe_ratio REAL NOT NULL, trade_count INTEGER NOT NULL, created_at TEXT DEFAULT datetime('now'))
   -- metrics are stored as COLUMNS (not a JSON blob) specifically so SQL can rank them

market_cache(bucket TEXT PRIMARY KEY /* e.g. markets:100 | simple:bitcoin,ethereum | ohlc:ethereum:7 | chart:solana:30 */,
             payload TEXT NOT NULL /* JSON */, fetched_at INTEGER NOT NULL /* ms epoch */)

INDEXES: idx_tx_user_time(user_id, created_at DESC), idx_tx_user_type(user_id, type), idx_tx_user_coin(user_id, coin_id),
         idx_sessions_expiry(expires_at), idx_equity_run(run_id), idx_backtests_user(user_id, created_at DESC)

API ROUTES (28 endpoints under /api; Vite dev server proxies /api so the browser uses one origin, no CORS)
Public:    GET /health (returns row counts) · GET /config (fx rate, min order, fee) ·
           POST /auth/signup* · POST /auth/login* · POST /auth/logout · GET /auth/session ·
           GET /market/coins?perPage · GET /market/price?ids · GET /market/ohlc?coinId&days · GET /market/chart?coinId&days   (* = rate limited)
Auth (HttpOnly cookie, else 401): GET /holdings · POST /wallet/create · POST /wallet/upi ·
           POST /trade/buy · POST /trade/sell (accepts either amount INR or exact coinUnits) · POST /trade/swap ·
           POST /orders · GET /orders · GET /activity?limit · GET /analytics · GET/POST /analytics/backtests ·
           DELETE /analytics/backtests/:id · GET /analytics/leaderboard ·
           POST /algo/runs · POST /algo/runs/:id/step · POST /algo/runs/:id/stop · GET /algo/runs

SERVER-SIDE SQL ANALYTICS (all GROUP BY aggregates, no JS aggregation)
- assetBreakdown: per coin_id SUM() of bought/sold units + paise, fees, trade_count, MIN/MAX created_at;
  realized P&L = sold_paise - sold_units * average_buy_price (AVERAGE-COST method, not FIFO);
  unrealized P&L = remaining_units * live CoinGecko price * FX * 100 - remaining_units * avg_cost (marked to market)
- dailyFlow: GROUP BY date(created_at) over last 30 days -> buy/sell/upi/swap/fees/event counts
- sourceSplit: GROUP BY source -> manual vs algo vs checkout volume share % ("does my algo actually do anything?")
- topTrades: ORDER BY inr_paise DESC LIMIT 8
- mostTradedCoins: GROUP BY coin_id HAVING COUNT(*) >= 2, with COUNT(DISTINCT date(created_at)) as active_days
- walletSummary: single-row lifetime totals (funded / buy volume / sell volume / swap volume / fees / events / first & last activity)
- strategyLeaderboard: GROUP BY strategy, AVG/MAX/MIN total_return, AVG win_rate, AVG max_drawdown,
  AVG sharpe_ratio, SUM trade_count, ORDER BY avg_sharpe DESC, avg_return DESC

ALGO TRADING (src/utils/algoStrategies.js, 748 lines)
6 strategies: RSI Mean Reversion, MA Crossover, Grid Trading, Dollar Cost Averaging, Momentum Breakout, Bollinger Bands.
Indicators implemented from scratch: RSI, SMA, EMA, Bollinger Bands.
Backtester: real OHLCV from CoinGecko (not fabricated), simulated slippage 0.05%-0.3%, 0.1% fee,
open position force-closed at end, outputs totalReturn %, winRate %, maxDrawdown %, trade count,
equity curve, annualized Sharpe ratio (avg daily return / stdev * sqrt(252)).
PaperTradingEngine (live mode): decides WHAT to trade; an injected `executor` callback carries the order to the
backend, so a live algo order moves the REAL wallet, holdings and activity feed exactly like a manual trade
(source = 'algo'). Rejected orders are counted as rejections, never booked as fills.

FRONTEND PAGES / ROUTES (all lazy-loaded)
/ Landing · /about About · /login · /signup (PublicRoute redirects if logged in) ·
/dashboard (ProtectedRoute + DashboardLayout) index Portfolio Overview · market Market Browser ·
algo Algo Trading Terminal (Builder / Backtest / Live) · analytics Analytics Dashboard · wallet Wallet & Holdings ·
payments Pay-by-crypto to UPI vendors (6 presets, simulated QR scan) · cart Shopping Cart · checkout Checkout form ·
order-summary Order Confirmation · upi UPI top-up · asset/:coinId Asset Detail · * 404
Extras: ErrorBoundary components, ProtectedRoute/PublicRoute guards, custom SVG charts
(AreaChart, CandleChart, Sparkline, AllocationGauge), OrderPanel for custom-amount buy/sell/add-to-cart.

FEATURES TO EXPLAIN
Live cached market data · portfolio tracking + allocation chart · buy/sell/swap with instant execution ·
shopping cart (Redux Toolkit + localStorage persistence) + checkout + order summary · simulated UPI wallet funding ·
pay vendors with crypto · custom SVG candlestick charts from real OHLC · 6-strategy algo terminal with
Builder/Backtest/Live modes where LIVE MODE EXECUTES REAL ORDERS against wallet+holdings · SQL-backed analytics ·
saved-backtest SQL leaderboard · code splitting · error boundaries · responsive dark UI

ARCHITECTURE DECISIONS TO JUSTIFY
1. Split state management: Context for auth (simple, rarely changes) / Redux for cart (complex mutations, many consumers) /
   custom hooks for market data (frequently updating, scoped to dashboard layout).
2. Server-side auth with HttpOnly cookie: no localStorage token to steal, scrypt never leaves the browser after signup,
   DB stores only hashed session tokens so a DB dump cannot be replayed as a session.
3. Atomic trading: BEGIN IMMEDIATE so a read-then-write sequence (check balance, then debit) cannot interleave
   between concurrent requests. The old localStorage version read a JSON blob, mutated it, wrote it back -> lost updates.
4. Paise-precision integer money: no floating point drift on repeated add/subtract.
5. Server-side shared SQLite market cache: browser polls every 45s and the live algo loop polls every 3s, both hit
   the SAME cached row, so the CoinGecko free tier is never hammered; restarts stay warm; multiple instances agree.
6. Real OHLCV from /ohlc and /market_chart instead of fabricated highs/lows (the old backtester invented them).
7. Backtest metrics as SQL columns so ranking/aggregation is a single GROUP BY query.
8. Handler-thin routes: routes.js only validates + delegates to services, so all SQL lives in exactly one place.
9. Client sends prices but the server RECOMPUTES coin quantity from the trusted price + FX rate,
   so a client cannot claim more coins than the rupees it spent.

TOOLING: server/show.js = read-only CLI database viewer (tables | schema | users | holdings | tx | pnl | daily |
sources | backtests | runs | cache | sql "SELECT ..."). Its `tx` view prints an AUDIT table comparing the stored
users.balance_paise against a balance DERIVED live from the transactions ledger and asserts MATCH.
Seed: server/seed.js is idempotent, creates demo@algotrade.test / demo1234 with a UPI top-up, three buys
(BTC/ETH/SOL) and a partial SOL sell so both realized and unrealized P&L exist.

KNOWN ISSUES (report these honestly in a "Limitations" section, do not invent fixes)
- Port mismatch in dev: dev.sh exports API_PORT=4010 and vite.config.js proxies /api to localhost:4010,
  but server/index.js reads process.env.PORT and defaults to 4000; no dotenv loader exists, so `pnpm dev`
  forwards API calls to a port where nothing listens unless PORT=4010 is exported.
- src/config/coins.js still grants STARTER_HOLDINGS (BTC 0.05, ETH 0.6, SOL 6, BNB 1.4, XRP 250) to new signups,
  which contradicts the claim that new accounts start with zero coins; the server seed does not do this.
- No automated tests exist (package.json lint is a placeholder echo).
- sessions table has no last-seen/rotation; rate limiter is per-process in-memory (breaks across multiple instances).
- Average-cost P&L was chosen over FIFO (FIFO would need a per-lot queue and cannot fit in one query).
````

---

## Prompt A — Full Project Report (visual + text + ER diagram)

```text
You are writing the official PROJECT REPORT for my academic submission. Audience: a
technical evaluation panel / viva examiner. Tone: precise, confident, no marketing fluff,
no invented facts. If something is not in the context above, write "not implemented" —
never guess. Output in Markdown.

Using ONLY the project context I pasted above, write a complete report with these sections:

1. Title page block — project name, version, one-line tagline, and a 5-line abstract.
2. Abstract + Introduction — what the app is, what problem it solves, that money/trading is simulated.
3. System Architecture — request flow browser -> Vite proxy -> Express route -> service -> SQLite.
   Include a Mermaid "graph LR" architecture diagram with 4 layers (React SPA | Express API |
   Services | SQLite DB | CoinGecko upstream) and label the arrows with the actual endpoints.
4. Tech Stack table — Layer | Technology | Version | Why this choice (one line each).
5. DATABASE DESIGN (the main section):
   a. Mermaid erDiagram using CROW'S FOOT notation for all 10 tables with every column, its SQL type,
      and constraints (PK, FK, UNIQUE, NOT NULL, CHECK, DEFAULT). Show cardinalities:
      users 1--0..* sessions, users 1--0..* holdings, users 1--0..* transactions,
      users 1--0..* orders, users 1--0..* algo_runs, users 1--0..* backtests,
      orders 1--1..* order_items, algo_runs 1--0..* algo_equity.
   b. A "Table catalogue" — one subsection per table: purpose, columns table (Name | Type | Constraints | Notes),
      and which page/feature reads or writes it.
   c. The full SQL DDL in one fenced sql block exactly as the schema describes.
   d. Index table: index name | columns | which query it serves | why it exists (point at the real
      analytics queries: user_id + created_at DESC for the ledger, (user_id,type) for dailyFlow,
      expires_at for session lookup, run_id for equity curves).
   e. Integrity & invariants: FK ON DELETE CASCADE, CHECK (balance_paise >= 0), CHECK (amount >= 0),
      composite PK on holdings, UNIQUE email/token_hash/order_no, and the conditional-UPDATE
      debit that makes overdraft impossible at the database level. Quote that UPDATE statement.
   f. Data types rationale: why paise (INTEGER) for money vs REAL for coin quantities, why TEXT for
      timestamps, why params_json TEXT for strategy parameters but flat columns for backtest metrics.
   g. Normalisation verdict: state which normal forms each table reaches (1NF/2NF/3NF), name the one
      deliberate denormalisation (holdings as a materialised position roll-up derived from transactions)
      and justify it as a read-performance trade-off.
6. Data flow / life of a trade — Mermaid sequenceDiagram: User -> Market page -> AuthContext ->
   POST /api/trade/buy -> tradeService.buyCoin -> BEGIN IMMEDIATE -> debit -> holdings upsert ->
   INSERT transaction -> COMMIT -> response -> Redux/context state -> ActivityFeed re-render.
7. Feature walkthrough — one short subsection per feature with the exact files and the exact API route(s) used.
8. Analytics as SQL — paste the 6 aggregate queries and explain what business question each answers;
   explain average-cost realized P&L vs unrealized mark-to-market, and why average cost was chosen over FIFO.
9. Algorithmic trading — the 6 strategies table (name | trigger rule | tunable params | defaults),
   backtest metrics (total return, win rate, max drawdown, Sharpe with the sqrt(252) annualisation,
   slippage 0.05-0.3%), and the key point that LIVE mode executes REAL orders into the same wallet/holdings/ledger.
10. Security & auth design — scrypt + per-user salt, timingSafeEqual, hashed session tokens, HttpOnly
    SameSite=Lax cookie, 24h/30d lifetimes, rate limiting 40/15min, generic login error to avoid account
    enumeration, server-side recomputation of coin quantity from trusted price + FX.
11. Performance & caching — WAL, shared SQLite market cache with TTL buckets, stale-on-failure,
    45s browser poll and 3s algo loop sharing one cached row, Vite manualChunks + lazy routes.
12. Limitations & honest gaps — list the known issues from the context verbatim (dev PORT mismatch,
    leftover STARTER_HOLDINGS, no automated tests, in-memory per-process rate limiter, no session rotation).
13. Future enhancements — 6 concrete, prioritised items.
14. Viva prep — 15 likely examiner questions with 2-4 sentence model answers, including at least:
    why integer paise, why BEGIN IMMEDIATE, why not an ORM, why node:sqlite over better-sqlite3,
    why HttpOnly cookie instead of JWT, how concurrent tabs are handled, how a balance is audited
    against the ledger, why the market data is proxied, how Sharpe is annualised, what happens if the
    upstream provider returns 429.
15. Appendix — full API endpoint table (Method | Path | Auth | Request body | Response | Table(s) touched)
    and the file-structure tree.

Formatting rules:
- Every diagram must be valid Mermaid in a fenced code block (mermaid).
- Use tables wherever a list of >3 items appears.
- Cite file paths from the context (e.g. server/services/tradeService.js) instead of vague claims.
- Keep each section under ~350 words except the database section, which should be the most detailed.
```

---

## Prompt B — Database-only deep-dive report

```text
Write a DATABASE DESIGN REPORT for AlgoTrade using ONLY the context I pasted above.
This is a standalone database document — keep frontend discussion to one sentence per table.

1. One-paragraph database summary: engine (node:sqlite, built into Node 22.5+, no native driver),
   storage file, WAL mode, foreign_keys ON, no ORM, paise-based money.
2. Mermaid erDiagram, crow's foot, ALL 10 tables, every column with type + constraint annotations,
   all FK relationships with ON DELETE CASCADE, and market_cache shown as a standalone cache table
   with no FK. Group the diagram visually into 4 clusters with %% comments: identity & session,
   money ledger, checkout, algo & analytics, cache.
3. For each table, a Markdown table of columns: Name | SQL type | Constraint | Meaning | Written by | Read by.
4. Relationship rules and cascade behaviour: what happens to holdings/transactions/sessions/backtests/
   algo runs when a user is deleted, and why CASCADE is safe here.
5. Constraint inventory table: PK, composite PK, UNIQUE, NOT NULL, CHECK (list every CHECK), DEFAULT, FK.
   Explain what each constraint prevents.
6. Index strategy table: index | columns | exact query it accelerates | why that column order
   (user_id first, created_at DESC) | what would degrade without it.
7. Consistency model: quote the conditional debit UPDATE, explain BEGIN IMMEDIATE vs deferred,
   the ROLLBACK path, and why a single-statement balance guard beats a check-then-debit in JS.
   Include a concurrency scenario: two browser tabs selling the same coin at once.
8. Derived vs stored data: which values are stored (balance_paise, holdings.amount) and which are derived
   by SQL (every analytics number). State the invariant that stored balance must always equal
   SUM(signed ledger amounts) and give the exact verification SQL that proves it (this is what
   server/show.js prints as its audit table).
9. Query catalogue — annotated SQL for: asset breakdown with average-cost realized P&L and
   mark-to-market unrealized P&L; 30-day daily flow; manual-vs-algo source split; top trades;
   repeat-coin detection using COUNT(DISTINCT date(created_at)); lifetime wallet summary;
   strategy leaderboard ordered by avg Sharpe. Annotate each with which index it uses.
10. Data-type & precision analysis: integer paise vs REAL floats vs (rejected) SQLite REAL money;
   rounding at toPaise; why coin amounts use REAL and toFixed(10); the 1e-12 tolerance on sells.
11. Schema evolution & migration story: idempotent CREATE TABLE IF NOT EXISTS at import time,
   no migration tool, and what that implies for production. Recommend a migration approach.
12. Database quality review: normalisation (1NF/2NF/3NF per table), intentional denormalisation,
   missing constraints or nullable columns a reviewer should question, plus 5 concrete improvements
   (e.g. ledger-only balance with a materialised view, sessions index on user_id, CHECK on
   inr_paise > 0, UTC storage + ISO conversion, backtest params JSON validation).
13. "Show the data" appendix: the read-only CLI viewer commands and what each query reveals.

Output: Markdown, valid Mermaid fenced blocks, tables over prose, no invented tables or columns.
```

---

## Prompt C — Diagram pack only (visual deliverable)

```text
Using ONLY the pasted context, produce a DIAGRAM PACK for AlgoTrade. Diagrams only — at most
one caption line each, no prose sections. All valid Mermaid in fenced code blocks, no styling hacks.

1. erDiagram — crow's foot, all 10 tables, columns with types and PK/FK/UNIQUE/CHECK annotations.
2. erDiagram — "money flow only" reduced view: users, transactions, holdings, orders, order_items.
3. graph TB — 3-tier architecture (React SPA / Express API + services / SQLite) plus CoinGecko
   upstream, arrows labelled with real endpoints and the /api proxy.
4. sequenceDiagram — POST /api/trade/buy from click to activity-feed update, including the
   BEGIN IMMEDIATE / debit / INSERT / COMMIT steps and a rejected branch labelled
   "409 Insufficient balance" when the conditional UPDATE changes 0 rows.
5. sequenceDiagram — login: signup -> scrypt hash -> insert user -> insert hashed session ->
   Set-Cookie HttpOnly -> later request -> resolveSession -> 401 branch on expiry.
6. sequenceDiagram — market data request: browser -> /api/market/coins -> cache hit/miss ->
   CoinGecko -> cache upsert -> stale-serving fallback on 429/timeout.
7. flowchart TD — algo live trading loop every 3s: fetch price -> strategy signal -> executor
   -> server transaction -> algo_equity point -> equity curve render, with the rejection branch
   incrementing rejections and NOT recording a fill.
8. flowchart LR — cart to order: Add to Cart -> Redux reducer -> localStorage persist ->
   Checkout form validate -> POST /orders -> one transaction debit per item -> orders +
   order_items + transactions(source='checkout') -> OrderSummary -> clearCart.
9. graph LR — analytics page: transactions table -> 6 aggregate queries -> 6 UI widgets.
10. stateDiagram-v2 — algo_runs status transitions (running -> stopped, stop_reason).
11. A compact Markdown table: diagram | what it proves to an examiner.

Rules: valid Mermaid syntax, unique participant names, no parentheses inside node labels,
keep every diagram readable at 12 nodes or fewer.
```

---

## Prompt D — Rendered visual report (Gemini Artifacts / HTML)

```text
Using ONLY the pasted context, produce a single self-contained HTML page (no external CDN, no
external images) that renders my project report as a dark-themed visual document.

Requirements:
- Inline CSS only, dark theme matching a trading dashboard: near-black background, teal/green
  accents, red for losses, monospace for SQL and code.
- Sections: Abstract | Architecture | Tech stack | ER diagram | Table catalogue | Index strategy |
  Consistency model | Analytics SQL | Strategies | Security | Limitations.
- Visual elements: CSS-drawn architecture diagram (flex/grid boxes + arrow labels), a CSS-drawn ER
  diagram using boxes and connector lines (or an inline SVG), Zebra-striped tables, monospace SQL
  blocks with syntax-ish highlighting via spans, and 4 pure-CSS metric cards (rows per table,
  28 API endpoints, 6 strategies, 10 tables).
- Include the 10-table schema as real collapsible <details> blocks containing the CREATE TABLE SQL.
- No JavaScript frameworks; a tiny vanilla script for collapsing/tabs is fine.
- Must render correctly at 1440px and stack at 390px width.
```

---

## Optional follow-up prompts

```text
Now grade this database design out of 100 against: normalisation, integrity constraints, indexing,
concurrency safety, query-ability, schema clarity, testability, production readiness. Give a score
per criterion, list the 3 weakest points, and the single highest-impact fix.
```

```text
Re-draw the ER diagram using ONLY the columns an examiner needs to understand relationships
(PK, FK, money columns, status/type CHECK columns). Keep it under 40 attributes total.
```

```text
Generate 10 realistic SQL questions a viva examiner could ask about this schema, plus the exact
answer query for each (e.g. "prove the wallet balance matches the ledger", "which strategy earns
best risk-adjusted return", "how much did the algo trade versus me").
```

---

## Bonus — hand-checked diagrams you can paste if Gemini's version fails

These were written directly from the real schema. If Gemini returns broken Mermaid, paste one of
these and say: *"fix only syntax errors, keep every column and constraint"*.

### ER diagram (all 10 tables, crow's foot)

```mermaid
erDiagram
    users ||--o{ sessions : "has 0..*"
    users ||--o{ holdings : "owns 0..*"
    users ||--o{ transactions : "generates 0..*"
    users ||--o{ orders : "places 0..*"
    users ||--o{ algo_runs : "starts 0..*"
    users ||--o{ backtests : "saves 0..*"
    orders ||--|{ order_items : "contains 1..*"
    algo_runs ||--o{ algo_equity : "records 0..*"

    users {
        integer id PK
        text name "NOT NULL"
        text email "UNIQUE NOT NULL"
        text initials "NOT NULL"
        text salt "scrypt salt 16 bytes hex"
        text password_hash "scrypt 64 bytes hex"
        text wallet_address "nullable"
        text wallet_created_at "nullable"
        integer balance_paise "NOT NULL DEFAULT 0 CHECK >= 0"
        text created_at "DEFAULT datetime now"
    }
    sessions {
        integer id PK
        integer user_id FK "ON DELETE CASCADE"
        text token_hash "UNIQUE - sha256 of cookie token"
        text created_at "DEFAULT datetime now"
        text expires_at "NOT NULL"
    }
    holdings {
        integer user_id PK FK "ON DELETE CASCADE"
        text coin_id PK "coingecko coin id"
        real amount "NOT NULL DEFAULT 0 CHECK >= 0"
        text updated_at "DEFAULT datetime now"
    }
    transactions {
        integer id PK
        integer user_id FK "ON DELETE CASCADE"
        text type "CHECK in buy sell swap upi"
        text coin_id "NOT NULL"
        text to_coin_id "swap target nullable"
        real coin_amount "NOT NULL"
        real to_coin_amount "nullable"
        integer inr_paise "money in paise"
        integer fee_paise "NOT NULL DEFAULT 0"
        real price_usd "nullable"
        text source "CHECK in manual algo checkout"
        text note "upi id or order no"
        text created_at "DEFAULT datetime now"
    }
    orders {
        integer id PK
        integer user_id FK "ON DELETE CASCADE"
        text order_no "UNIQUE - ORD base36"
        text name "NOT NULL"
        text email "NOT NULL"
        integer total_paise "NOT NULL"
        text created_at "DEFAULT datetime now"
    }
    order_items {
        integer id PK
        integer order_id FK "ON DELETE CASCADE"
        text coin_id "NOT NULL"
        text name "NOT NULL"
        text symbol "NOT NULL"
        integer quantity "NOT NULL"
        real coin_amount "NOT NULL"
        integer cost_paise "NOT NULL"
    }
    algo_runs {
        integer id PK
        integer user_id FK "ON DELETE CASCADE"
        text strategy "NOT NULL"
        text coin_id "NOT NULL"
        text params_json "NOT NULL"
        integer initial_paise "NOT NULL"
        text status "CHECK in running stopped"
        integer trades "NOT NULL DEFAULT 0"
        text stop_reason "nullable"
        text started_at "DEFAULT datetime now"
        text ended_at "nullable"
    }
    algo_equity {
        integer id PK
        integer run_id FK "ON DELETE CASCADE"
        integer equity_paise "NOT NULL"
        text action "buy sell or reject reason"
        text recorded_at "DEFAULT datetime now"
    }
    backtests {
        integer id PK
        integer user_id FK "ON DELETE CASCADE"
        text strategy "NOT NULL"
        text coin_id "NOT NULL"
        text params_json "NOT NULL"
        integer initial_paise "NOT NULL"
        integer final_paise "NOT NULL"
        real total_return "NOT NULL"
        real win_rate "NOT NULL"
        real max_drawdown "NOT NULL"
        real sharpe_ratio "NOT NULL"
        integer trade_count "NOT NULL"
        text created_at "DEFAULT datetime now"
    }
    market_cache {
        text bucket PK "markets 100 | ohlc ethereum 7 | chart solana 30"
        text payload "NOT NULL JSON"
        integer fetched_at "NOT NULL ms epoch"
    }
```

### Architecture (4 layers, labelled with real endpoints)

```mermaid
graph LR
    UI["React 18 SPA on Vite :3000"]
    API["Express 5 API on /api"]
    SVC["Services: trade / analytics / market"]
    DB["SQLite node:sqlite in WAL mode"]
    CG["CoinGecko API"]

    UI -->|"GET /api/market/coins"| API
    UI -->|"POST /api/trade/buy"| API
    UI -->|"GET /api/analytics"| API
    API --> SVC
    SVC --> DB
    SVC -->|"proxy + 30s shared cache"| CG
```

### Life of a buy order (including the rejection branch)

```mermaid
sequenceDiagram
    participant U as User
    participant M as Market page
    participant A as AuthContext
    participant R as routes.js
    participant T as tradeService
    participant D as SQLite

    U->>M: type INR amount, click Buy
    M->>A: buyCrypto(coin, amount)
    A->>R: POST /api/trade/buy with session cookie
    R->>T: buyCoin userId, priceUsd, amountInr
    T->>D: BEGIN IMMEDIATE
    T->>D: UPDATE users SET balance = balance - paise WHERE id = ? AND balance >= paise
    alt 0 rows changed
        D-->>T: changes = 0
        T->>D: ROLLBACK
        T-->>A: 409 Insufficient balance
    else 1 row changed
        T->>D: UPSERT holdings amount = amount + units
        T->>D: INSERT INTO transactions source = manual
        T->>D: COMMIT
        T-->>A: user + holdings + coinAmount
        A->>M: state updated, ActivityFeed refreshes
    end
```
