# AlgoTrade

A premium algorithmic crypto trading dashboard with an Express + SQLite backend.
<p align="center">
  <img src="https://ik.imagekit.io/nyhyv56axt/AlgoTrade%20Fintech%20Trading%20Dashboard.png" alt="AlgoTrade — Algorithmic Crypto Trading Dashboard" width="100%" />
</p>




## Features

- **Live Market Data**: Real-time cryptocurrency prices from CoinGecko via a server-side cached proxy (30 s cache, timeout + retry + 429 handling)
- **Portfolio Management**: Track holdings, view allocation charts, monitor profit/loss
- **Trading Operations**: Buy, sell, and swap crypto assets with instant order execution
- **Shopping Cart**: Add assets to cart, adjust quantities, and checkout in bulk
- **UPI Payments**: Simulated wallet funding via UPI integration
- **Candlestick Charts**: Custom SVG-based OHLC candlestick visualization (real OHLC from CoinGecko)
- **Algorithmic Trading Terminal**: 6 built-in strategies (RSI, MA Crossover, Grid, DCA, Momentum, Bollinger) with Builder / Backtest / Live modes
  - **Live paper trading executes real orders** against your wallet, holdings and activity feed
  - Backtests use real OHLCV history from CoinGecko (not fabricated data)
  - Saved backtests populate a SQL leaderboard to compare strategies
- **Analytics Dashboard**: SQL-backed portfolio P&L, daily flow, manual-vs-algo split, strategy leaderboard, largest trades
- **Responsive Design**: Dark-themed UI optimized for desktop and mobile
- **Code Splitting**: Lazy-loaded routes for optimal performance
- **Error Boundaries**: Graceful error recovery without full page crashes

## Tech Stack

| Layer | Technology |
|-------|------------|
| Framework | React 18 |
| Build Tool | Vite 5 |
| Routing | React Router v6 |
| State Management | Redux Toolkit (cart) + Context API (auth) |
| Styling | Vanilla CSS with CSS custom properties |
| Charts | Custom SVG (zero dependencies) |
| Market Data | CoinGecko REST API (proxied + cached) |
| Backend | Express 5 + node:sqlite (built-in, no native driver) |
| Auth | scrypt password hashing, HttpOnly session cookie |
| Trading | Atomic SQLite transactions, paise-precision money |

## Getting Started

### Prerequisites

- Node.js >= 22.5 (for built-in `node:sqlite`)
- pnpm (recommended) or npm

### Installation

```bash
# Clone the repository
git clone <repo-url>
cd algotrade

# Install dependencies
pnpm install

# Start both servers (API on 4010, Vite on 3000 with /api proxy)
pnpm dev
```

The app opens at `http://localhost:3000`.  
The API server runs at `http://localhost:4010` and serves the built frontend in production.

### One-command demo

```bash
pnpm dev
# click "Explore with the demo account" on the login page
```

A seeded demo account (`demo@algotrade.test` / `demo1234`) is created on first API start with realistic trades so every page (Analytics, Algo Trading, Wallet) shows real data immediately.

### Environment Variables

Copy `.env.example` to `.env.local` and configure:

```bash
cp .env.example .env.local
```

| Variable | Description | Default |
|----------|-------------|---------|
| `VITE_COINGECKO_BASE_URL` | CoinGecko API endpoint | `https://api.coingecko.com/api/v3` |
| `VITE_USD_TO_INR_RATE` | USD to INR conversion rate | `83` |
| `VITE_MIN_ORDER_INR` | Minimum order amount | `100` |
| `VITE_SWAP_FEE_RATE` | Swap platform fee (decimal) | `0.015` |
| `PORT` | API server port | `4010` |
| `DATABASE_PATH` | SQLite file location | `server/data/algotrade.db` |
| `MARKET_CACHE_TTL_MS` | Top-100 cache TTL | `30000` |

### Production Build

```bash
pnpm build
PORT=4010 node server/index.js
```

The API server serves `dist/` statically and handles `/api` — deploy the single binary + SQLite file anywhere (Fly.io, Railway, Render, Docker, bare metal).

## Project Structure

```
src/
├── api/              # Frontend HTTP client + market data client
│   ├── client.js     # Tiny fetch wrapper (credentials: same-origin)
│   ├── backend.js    # Auth, wallet, trading, analytics, algo calls
│   └── market.js     # Proxied CoinGecko (cached by server)
├── components/       # Reusable UI components
│   ├── charts/       # SVG chart components
│   └── ...
├── config/           # Static configuration
├── context/          # React Context providers
│   └── AuthContext.jsx
├── hooks/            # Custom React hooks
│   ├── useCryptoMarket.js
│   └── useActivity.js
├── pages/            # Route-level page components
│   ├── AlgoTrading.jsx   # Builder / Backtest / Live modes
│   ├── Analytics.jsx     # SQL-backed P&L, daily flow, leaderboard
│   └── ...
├── store/            # Redux store & slices
│   ├── store.js
│   └── cartSlice.js
├── styles/           # CSS stylesheets
├── utils/            # Pure utility functions
├── App.jsx           # Root component with routing
└── main.jsx          # Application entry point

server/
├── index.js               # Express app + static dist/ + seed
├── db.js                  # SQLite schema + helpers (paise money)
├── auth.js                # scrypt + HttpOnly session cookie
├── routes.js              # /api routes (auth, wallet, trades, market, analytics, algo)
├── seed.js                # Demo account seeded on first boot
└── services/
    ├── tradeService.js    # Atomic buy/sell/swap/upi/checkout
    ├── analyticsService.js # SQL aggregates for Analytics page
    └── marketService.js   # CoinGecko proxy + SQLite cache + OHLCV
```

## Routes

| Path | Page | Auth Required |
|------|------|---------------|
| `/` | Landing | No |
| `/about` | About | No |
| `/login` | Login | No (redirects if authenticated) |
| `/signup` | Sign Up | No (redirects if authenticated) |
| `/dashboard` | Portfolio Overview | Yes |
| `/dashboard/market` | Market Browser | Yes |
| `/dashboard/wallet` | Wallet & Holdings | Yes |
| `/dashboard/cart` | Shopping Cart | Yes |
| `/dashboard/checkout` | Checkout | Yes |
| `/dashboard/order-summary` | Order Confirmation | Yes |
| `/dashboard/upi` | UPI Payments | Yes |
| `/dashboard/asset/:coinId` | Asset Detail | Yes |
| `/dashboard/algo` | Algorithmic Trading Terminal | Yes |
| `/dashboard/analytics` | Analytics Dashboard | Yes |
| `*` | 404 Not Found | No |

## Architecture Decisions

- **State Management Split**: Auth state uses Context API (simple, rarely changes), cart uses Redux Toolkit (complex mutations, many consumers), market data uses custom hooks with local state (frequently updating, scoped to layout).
- **Server-Side Auth**: Passwords hashed with scrypt on the server, never leave the browser after signup. Session via HttpOnly cookie — no localStorage tokens to steal.
- **Atomic Trading**: Every buy/sell/swap/upi/checkout runs in a single SQLite IMMEDIATE transaction; concurrent requests cannot interleave balance checks and debits.
- **Paise-Precision Money**: All INR amounts stored as integer paise (1 INR = 100 paise) so repeated arithmetic never drifts.
- **Zero Chart Dependencies**: All charts (area, candlestick, sparkline, gauge) are custom SVG components, eliminating heavy chart library dependencies.
- **Server-Side Market Cache**: One SQLite cache shared by all clients; the 45 s browser poll and the 3 s algo loop both hit the same cached response. CoinGecko free tier is never hammered.
- **Real OHLCV for Backtests**: Backtests and candlestick charts use CoinGecko `/ohlc` and `/market_chart` endpoints, not fabricated highs/lows/volumes.
- **Saved Backtest Leaderboard**: Every backtest run is persisted to SQL; the Analytics page ranks strategies by avg Sharpe, return, drawdown across all runs.

## Deployment

The API server serves the built frontend and the SQLite database file is self-contained.

```bash
pnpm build
PORT=4010 node server/index.js
```

- **Fly.io / Railway / Render**: Single container, disk for SQLite, done.
- **Docker**: `COPY . /app && RUN pnpm install && RUN pnpm build && CMD node server/index.js`
- **Static hosts (Vercel/Netlify/Cloudflare)**: Frontend only — you'd need a separate API host.

## License

MIT
