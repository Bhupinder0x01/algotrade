/**
 * Tiny HTTP helper for our own backend.
 *
 * Every request goes to /api/... which the Vite dev server forwards to the
 * Node/SQLite server (see vite.config.js), so the browser only ever talks to
 * one origin and no CORS setup is needed.
 *
 * One rule the whole app follows: errors are thrown, never swallowed.
 * Every page already has a try/catch that shows err.message to the user.
 */
async function request(path, { method = 'GET', body, signal } = {}) {
  const res = await fetch(`/api${path}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    credentials: 'same-origin', // send/receive the session cookie
    signal,
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const message = data?.error || `Request failed (${res.status}).`;
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  return data;
}

export const apiGet = (path) => request(path);
export const apiPost = (path, body) => request(path, { method: 'POST', body });
export const apiDelete = (path) => request(path, { method: 'DELETE' });
