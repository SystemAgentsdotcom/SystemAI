#!/usr/bin/env bash
# Starts AI Video Generator on this Mac.
#   (default)  website at http://localhost:8000, only on this computer
#   --online   also creates a free public link (Cloudflare quick tunnel) to share with others
#   --test     print the address and exit, leaving everything running (for automated checks)
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ONLINE=0
TEST=0
for a in "$@"; do
  case "$a" in
    --online) ONLINE=1 ;;
    --test) TEST=1 ;;
  esac
done
for b in /opt/homebrew/bin /usr/local/bin; do [ -d "$b" ] && PATH="$b:$PATH"; done
export PATH
PY="$ROOT/backend/.venv/bin/python"
LOGS="$ROOT/storage/logs"
PORT=8000
mkdir -p "$LOGS"

cyan() { printf '\033[36m%s\033[0m\n' "$1"; }
green() { printf '\033[32m%s\033[0m\n' "$1"; }
yellow() { printf '\033[33m%s\033[0m\n' "$1"; }
red() { printf '\033[31m%s\033[0m\n' "$1"; }
stop_server() { pkill -f "uvicorn app.main:app" 2>/dev/null; }

echo
cyan '  AI Video Generator - starting...'
echo

[ -x "$PY" ] || { red '  Setup has not been run yet. Open "Mac - 1 Setup (first time only).command" first.'; exit 1; }
if [ ! -f "$ROOT/frontend/out/index.html" ]; then
  echo '  Building the website (first time only, 1-2 minutes)...'
  (cd "$ROOT/frontend" && npm run build >/dev/null)
fi

# Stop anything left over from a previous run.
stop_server
[ "$ONLINE" = 1 ] && pkill -x cloudflared 2>/dev/null
sleep 0.5

# 0. Local AI (Ollama) that plans the scenes. Without it, a simpler rule-based planner is used.
ollama_up() { curl -s -m 2 http://127.0.0.1:11434/api/version >/dev/null; }
if ! ollama_up && command -v ollama >/dev/null 2>&1; then
  (nohup ollama serve >"$LOGS/ollama.log" 2>&1 &)
  for _ in $(seq 1 20); do ollama_up && break; sleep 1; done
fi
if ollama_up; then green '  [ok] Local AI (Ollama) is running'; else yellow '  [!] Local AI is not running: scenes will be planned with simple rules'; fi

# 1. Server (API + website + video rendering). Output goes straight to log files.
(cd "$ROOT/backend" && nohup "$PY" -m uvicorn app.main:app --port "$PORT" >"$LOGS/server.out.log" 2>"$LOGS/server.log" &)
OK=0
for _ in $(seq 1 60); do
  sleep 0.5
  if curl -s -m 2 "http://127.0.0.1:$PORT/api/health" >/dev/null; then OK=1; break; fi
done
[ "$OK" = 1 ] || { red '  The server did not start. See storage/logs/server.log'; exit 1; }
green '  [ok] Server is running'
URL="http://localhost:$PORT"

# 2. Optional free public link.
if [ "$ONLINE" = 1 ]; then
  command -v cloudflared >/dev/null 2>&1 || { red '  Cloudflare Tunnel is not installed. Run setup again and answer "y" to the Cloudflare question.'; stop_server; exit 1; }
  rm -f "$LOGS/tunnel.log"
  (nohup cloudflared tunnel --no-autoupdate --url "http://localhost:$PORT" >"$LOGS/tunnel.out.log" 2>"$LOGS/tunnel.log" &)
  PUBLIC=""
  for _ in $(seq 1 90); do
    sleep 1
    PUBLIC=$(grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' "$LOGS/tunnel.log" 2>/dev/null | head -n 1)
    [ -n "$PUBLIC" ] && break
  done
  [ -n "$PUBLIC" ] || { red '  The online link could not be created. Check the internet connection and try again.'; stop_server; exit 1; }
  # Wait until the new link exists in DNS (ask Cloudflare's resolver directly so the Mac doesn't cache "not found").
  HOST="${PUBLIC#https://}"
  for _ in $(seq 1 30); do
    [ -n "$(dig +short @1.1.1.1 "$HOST" A 2>/dev/null)" ] && break
    sleep 2
  done
  sleep 3
  URL="$PUBLIC"
  printf '%s\n' "$URL" >"$ROOT/LINK-WEBSITE.txt"
fi

PW=$(grep -E '^APP_PASSWORD=' "$ROOT/backend/.env" 2>/dev/null | head -n 1 | cut -d= -f2-)
printf '%s' "$URL" | pbcopy 2>/dev/null

echo
cyan '  ============================================================'
yellow "   WEBSITE:   $URL"
if [ -n "$PW" ]; then yellow "   Password:  $PW"; else yellow '   Password:  (none)'; fi
cyan '  ============================================================'
if [ "$ONLINE" = 1 ]; then
  echo '   Share this link with others. It changes every time you restart.'
  echo '   Tip: set a password in backend/.env before sharing a link publicly.'
else
  echo '   Only this computer can open it. Use "Mac - 3 Start Website (online link).command" to share it.'
fi
echo '   The address was copied to the clipboard.'
echo

[ "$TEST" = 1 ] && { echo "$URL"; exit 0; }

open "$URL"
echo '  Keep this window open while the website is in use.'
read -r -p '  Press Enter to STOP the website ' _
[ "$ONLINE" = 1 ] && pkill -x cloudflared 2>/dev/null
stop_server
rm -f "$ROOT/LINK-WEBSITE.txt"
green '  Website stopped.'
