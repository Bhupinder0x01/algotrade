/**
 * AlgoTrade API server.
 *
 * Express + node:sqlite (built into Node.js 22.5+). No native database driver,
 * no ORM, no external auth service.
 *
 *   node server/index.js            -> http://localhost:4000
 *
 * In development the Vite dev server proxies /api here, so the browser talks to
 * a single origin and no CORS configuration is needed.
 */
import express from 'express';
import path from 'node:path';
import { router } from './routes.js';
import { DB_PATH } from './db.js';
import { ApiError } from './services/tradeService.js';
import { seedDemoUser, DEMO_EMAIL, DEMO_PASSWORD } from './seed.js';

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const DIST_DIR = path.resolve(import.meta.dirname, '..', 'dist');

// Sessions travel in an HttpOnly cookie, so only same-origin requests are useful.
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));

if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);

// Log only non-static API calls, and never the body (it contains passwords).
app.use('/api', (req, res, next) => {
  const started = Date.now();
  res.on('finish', () => {
    if (process.env.QUIET === '1') return;
    console.log(`${req.method} ${req.originalUrl} -> ${res.statusCode} (${Date.now() - started}ms)`);
  });
  next();
});

app.use('/api', router);

// Serve the built frontend when it exists, so `node server/index.js` alone
// runs the whole application from one process.
app.use(
  express.static(DIST_DIR, {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache');
      else res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  })
);

// Client-side routes fall through to index.html.
app.get(/^\/(?!api\/).*/, (req, res, next) => {
  res.sendFile(path.join(DIST_DIR, 'index.html'), (err) => {
    if (err) next();
  });
});

app.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

// Central error handler: services throw ApiError with a status.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  if (err instanceof ApiError) return res.status(err.status).json({ error: err.message });

  if (err?.type === 'entity.too.large') return res.status(413).json({ error: 'Request body is too large.' });
  if (err?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed request body.' });

  console.error('[unhandled]', err);
  res.status(500).json({ error: 'Something went wrong on our side.' });
});

const server = app.listen(PORT, () => {
  console.log(`AlgoTrade API listening on http://localhost:${PORT}`);
  console.log(`SQLite database: ${DB_PATH}`);

  // Demo account so the app is not empty on first run.
  const { created } = seedDemoUser();
  if (created) {
    console.log(`Demo login -> ${DEMO_EMAIL} / ${DEMO_PASSWORD}`);
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}

export default app;
