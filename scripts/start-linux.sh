#!/usr/bin/env bash
# Starts AI Video Generator on Linux (GitHub Codespaces or a server) on port 8000, in the background.
#   bash scripts/start-linux.sh          start (or restart) the website
#   bash scripts/start-linux.sh --stop   stop it
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PY="$ROOT/backend/.venv/bin/python"
LOGS="$ROOT/storage/logs"
PORT=8000
mkdir -p "$LOGS"

green() { printf '\033[32m%s\033[0m\n' "$1"; }
yellow() { printf '\033[33m%s\033[0m\n' "$1"; }
red() { printf '\033[31m%s\033[0m\n' "$1"; }
stop_server() { pkill -f "uvicorn app.main:app" 2>/dev/null; sleep 0.5; }

if [ "${1:-}" = "--stop" ]; then stop_server; green '  Website stopped.'; exit 0; fi

# When the Codespace was just created, setup may still be running: wait for it.
if pgrep -f "scripts/setup-linux.sh" >/dev/null 2>&1; then
  yellow '  Setup is still running (first start takes 10-15 minutes). Waiting for it to finish...'
  while pgrep -f "scripts/setup-linux.sh" >/dev/null 2>&1; do sleep 5; done
fi
[ -x "$PY" ] || { red '  Setup has not been run yet. Run: bash scripts/setup-linux.sh'; exit 1; }

# Pick up packages added by a code update, then make sure the website is built.
bash "$ROOT/scripts/deps-linux.sh" || { red '  Installing updated packages failed.'; exit 1; }
if [ ! -f "$ROOT/frontend/out/index.html" ]; then
  echo '  Building the website (1-2 minutes)...'
  (cd "$ROOT/frontend" && npm run build >/dev/null) || { red '  Building the website failed.'; exit 1; }
fi

stop_server
(cd "$ROOT/backend" && nohup "$PY" -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" \
  >"$LOGS/server.out.log" 2>"$LOGS/server.log" &)
OK=0
for _ in $(seq 1 60); do
  sleep 0.5
  if curl -s -m 2 "http://127.0.0.1:$PORT/api/health" >/dev/null; then OK=1; break; fi
done
[ "$OK" = 1 ] || { red "  The server did not start. Last lines of storage/logs/server.log:"; tail -n 20 "$LOGS/server.log"; exit 1; }

if [ -n "${CODESPACE_NAME:-}" ] && [ -n "${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-}" ]; then
  URL="https://${CODESPACE_NAME}-${PORT}.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN}"
else
  URL="http://localhost:$PORT"
fi
PW=$(grep -E '^APP_PASSWORD=' "$ROOT/backend/.env" 2>/dev/null | head -n 1 | cut -d= -f2-)

echo
green '  ============================================================'
yellow "   WEBSITE:   $URL"
if [ -n "$PW" ]; then yellow "   Password:  $PW"; else yellow '   Password:  (none)'; fi
green '  ============================================================'
if [ -n "${CODESPACE_NAME:-}" ]; then
  echo '   Only you can open this link (GitHub login). To show it to others:'
  echo '   Ports tab -> right-click port 8000 -> Port Visibility -> Public'
  echo '   (set a password in backend/.env first, then run this script again).'
fi
echo '   Logs: storage/logs/server.log    Stop: bash scripts/start-linux.sh --stop'
