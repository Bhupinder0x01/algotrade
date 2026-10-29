/**
 * Authentication: scrypt password hashing + hashed session tokens in httpOnly cookies.
 *
 * Replaces the previous client-side FNV-1a hash (which was documented as
 * SHA-256 but was not) and the localStorage session. Passwords now never
 * reach the browser after signup, and the stored token is only ever kept
 * in hashed form so a database dump cannot be replayed as a session.
 */
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

const KEY_LEN = 64;
const SESSION_COOKIE = 'algotrade_session';
const REMEMBER_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export function generateSalt() {
  return randomBytes(16).toString('hex');
}

export function hashPassword(password, salt) {
  return scryptSync(String(password), salt, KEY_LEN).toString('hex');
}

export function verifyPassword(password, salt, expectedHash) {
  const actual = scryptSync(String(password), salt, KEY_LEN);
  const expected = Buffer.from(String(expectedHash), 'hex');
  // Length check before timingSafeEqual, which requires equal-length buffers.
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function createSession(db, userId, remember) {
  const token = randomBytes(32).toString('hex');
  const maxAgeMs = remember ? REMEMBER_MS : 0;
  const lifetimeSeconds = remember ? REMEMBER_MS / 1000 : 24 * 60 * 60;

  db.prepare(
    `INSERT INTO sessions (user_id, token_hash, expires_at)
     VALUES (?, ?, datetime('now', ?))`
  ).run(userId, hashToken(token), `+${lifetimeSeconds} seconds`);

  return { token, maxAgeMs };
}

export function resolveSession(db, token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT s.id, s.user_id, s.expires_at, u.*
         FROM sessions s
         JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`
    )
    .get(hashToken(token));
  if (!row) return null;

  const expired = db
    .prepare(`SELECT CASE WHEN datetime('now') > ? THEN 1 ELSE 0 END AS is_expired`)
    .get(row.expires_at);
  if (expired?.is_expired) {
    db.prepare('DELETE FROM sessions WHERE id = ?').run(row.id);
    return null;
  }
  return row;
}

export function destroySession(db, token) {
  if (!token) return;
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}

export function destroyAllSessions(db, userId) {
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
}

/* ------------------------------------------------------------------ *
 * Cookie plumbing (no cookie-parser dependency needed)
 * ------------------------------------------------------------------ */

export function readSessionCookie(req) {
  const header = req.headers.cookie;
  if (!header) return null;
  for (const part of header.split(';')) {
    const eq = part.indexOf('=');
    if (eq === -1) continue;
    const name = part.slice(0, eq).trim();
    if (name !== SESSION_COOKIE) continue;
    let value = part.slice(eq + 1).trim();
    try {
      value = decodeURIComponent(value);
    } catch {
      /* keep raw value */
    }
    return value;
  }
  return null;
}

export function setSessionCookie(res, token, maxAgeMs) {
  const bits = [
    `${SESSION_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Lax',
    'Path=/',
  ];
  // maxAgeMs === 0 means a browser-session cookie (cleared on close).
  if (maxAgeMs > 0) bits.push(`Max-Age=${Math.floor(maxAgeMs / 1000)}`);
  res.setHeader('Set-Cookie', bits.join('; '));
}

export function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`);
}

/* ------------------------------------------------------------------ *
 * Rate limiting: fixed window per IP, kept in memory.
 * Guards the credential endpoints against brute force.
 * ------------------------------------------------------------------ */

const windows = new Map();

function rateLimit({ windowMs, max, key }) {
  const now = Date.now();
  const entry = windows.get(key);
  if (!entry || now > entry.resetAt) {
    windows.set(key, { count: 1, resetAt: now + windowMs });
    return { allowed: true, retryAfter: 0 };
  }
  entry.count += 1;
  if (entry.count > max) return { allowed: false, retryAfter: Math.ceil((entry.resetAt - now) / 1000) };
  return { allowed: true, retryAfter: 0 };
}

// Opportunistic cleanup so the map cannot grow without bound.
setInterval(() => {
  const now = Date.now();
  for (const [key, entry] of windows) if (now > entry.resetAt) windows.delete(key);
}, 60_000).unref();

export function rateLimitMiddleware({ windowMs = 15 * 60_000, max = 40 } = {}) {
  return (req, res, next) => {
    const ip = req.ip || req.socket?.remoteAddress || 'unknown';
    const scope = `${req.method}:${req.path}:${ip}`;
    const { allowed, retryAfter } = rateLimit({ windowMs, max, key: scope });
    if (!allowed) {
      res.setHeader('Retry-After', String(retryAfter));
      return res.status(429).json({ error: `Too many attempts. Try again in ${retryAfter}s.` });
    }
    next();
  };
}

export { SESSION_COOKIE };
