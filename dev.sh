#!/usr/bin/env bash
# Start both servers for local development:
#   ./dev.sh
#
#   http://localhost:3000  -> Vite dev server (the React app)
#   http://localhost:4010  -> Express API with the SQLite database
#
# The Vite dev server proxies /api to the API server, so the app is fully
# functional from a single URL. Ctrl+C stops both.
set -e
cd "$(dirname "$0")"

API_PORT="${API_PORT:-4010}"
export API_PORT

# Make sure the native Vite binaries are executable on this machine.
xattr -dr com.apple.quarantine node_modules 2>/dev/null || true

echo "Starting API server on port $API_PORT..."
node server/index.js &
API_PID=$!

# Give the API a moment to boot, then start Vite.
sleep 1
echo "Starting Vite dev server on port 3000..."
node node_modules/vite/bin/vite.js &
VITE_PID=$!

trap 'kill $API_PID $VITE_PID 2>/dev/null' EXIT
wait
