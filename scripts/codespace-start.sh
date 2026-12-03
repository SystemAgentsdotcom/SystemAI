#!/usr/bin/env bash
# Starts the local AI and the website inside GitHub Codespaces (runs automatically on every start).
# Run it by hand to restart:  bash scripts/codespace-start.sh
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOGS="$ROOT/storage/logs"
mkdir -p "$LOGS"
PORT=8000

if [ ! -x "$ROOT/backend/.venv/bin/python" ]; then
  echo "Setup has not finished yet. Run: bash scripts/codespace-setup.sh"
  exit 0
fi

# One-time: English became the default spoken language (setups before that wrote Indonesian).
if [ ! -f "$ROOT/storage/.default-language-en" ] && [ -f "$ROOT/backend/.env" ]; then
  sed -i 's/^WHISPER_LANGUAGE=id$/WHISPER_LANGUAGE=en/' "$ROOT/backend/.env"
  touch "$ROOT/storage/.default-language-en"
fi

# One-time: the website no longer has a password by default. Remove the random password that older
# setups generated (a password from a Codespaces secret named APP_PASSWORD is kept).
if [ ! -f "$ROOT/storage/.password-default-off" ] && [ -f "$ROOT/backend/.env" ]; then
  [ -z "${APP_PASSWORD:-}" ] && sed -i 's/^APP_PASSWORD=.*/APP_PASSWORD=/' "$ROOT/backend/.env"
  touch "$ROOT/storage/.password-default-off"
fi

# A branch that does not track GitHub's copy would never be updated: connect it once (main → origin/main).
if ! git -C "$ROOT" rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
  BRANCH=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD 2>/dev/null)
  if [ -n "$BRANCH" ] && [ "$BRANCH" != "HEAD" ] && timeout 60 git -C "$ROOT" fetch -q origin "$BRANCH" 2>/dev/null; then
    git -C "$ROOT" branch -q --set-upstream-to="origin/$BRANCH" "$BRANCH" 2>/dev/null \
      && echo "Connected branch $BRANCH to GitHub (origin/$BRANCH) for automatic updates."
  fi
fi

# Automatic update: take the newest code from GitHub. Only fast-forwards, so nothing local is ever
# overwritten; if that is not possible the current version keeps running and a hint is shown.
if git -C "$ROOT" rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
  echo "Checking GitHub for a newer version..."
  BEFORE=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null)
  # Edits made inside the codespace to tracked files (an opened README, a line-ending change) would
  # block the update forever; they are put aside with "git stash" (get them back: git stash pop).
  if [ -n "$(git -C "$ROOT" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
    git -C "$ROOT" stash push -q -m "auto-update $(date '+%Y-%m-%d %H:%M')" 2>>"$LOGS/update.log" \
      && echo "  Local edits put aside (git stash list) so the update can go ahead."
  fi
  if timeout 120 git -C "$ROOT" pull --ff-only -q 2>"$LOGS/update.log"; then
    # Updated: continue with the new version of this script (once).
    if [ "$(git -C "$ROOT" rev-parse HEAD 2>/dev/null)" != "$BEFORE" ] && [ -z "${AIVG_UPDATED:-}" ]; then
      echo "  New version downloaded."
      AIVG_UPDATED=1 exec bash "$ROOT/scripts/codespace-start.sh" "$@"
    fi
  else
    echo "  [!] Could not update automatically (see storage/logs/update.log). The current version keeps running."
    echo "      To force the newest version: git fetch && git reset --hard @{u} && bash scripts/codespace-start.sh"
  fi
fi

if ! git -C "$ROOT" rev-parse --abbrev-ref '@{u}' >/dev/null 2>&1; then
  echo "  [!] This copy is not connected to GitHub, so it cannot update itself."
  echo "      Fix once: git fetch origin && git branch --set-upstream-to=origin/main main"
fi

# After an update: bring the Python packages and the website up to date. Runs only when the code
# changed since the last start (takes 1-3 minutes then; otherwise nothing happens).
STAMP="$ROOT/storage/.built-commit"
COMMIT=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null || echo unknown)
if [ "$(cat "$STAMP" 2>/dev/null)" != "$COMMIT" ]; then
  echo "New code found: updating packages and rebuilding the website (1-3 minutes)..."
  if "$ROOT/backend/.venv/bin/python" -m pip install -q -r "$ROOT/backend/requirements.txt" \
    && (cd "$ROOT/renderer" && npm ci --no-audit --no-fund --loglevel=error) \
    && (cd "$ROOT/frontend" && npm ci --no-audit --no-fund --loglevel=error && npm run build >"$LOGS/frontend-build.log" 2>&1); then
    echo "$COMMIT" > "$STAMP"
  else
    echo "  [!] Updating failed; see $LOGS/frontend-build.log. The previous version keeps running."
  fi
fi

if command -v ollama >/dev/null 2>&1 && ! curl -s -m 2 http://127.0.0.1:11434/api/version >/dev/null; then
  setsid nohup ollama serve >"$LOGS/ollama.log" 2>&1 < /dev/null &
fi
# The backup local AI model: download it in the background when it is missing (e.g. after it changed),
# so the website starts right away. The old qwen3:4b is removed to free disk space.
LOCAL_MODEL="${OLLAMA_MODEL:-granite4.2:3b}"
if command -v ollama >/dev/null 2>&1; then
  (for _ in $(seq 1 30); do curl -s -m 2 http://127.0.0.1:11434/api/version >/dev/null && break; sleep 1; done
   ollama list 2>/dev/null | grep -q "^${LOCAL_MODEL}" || ollama pull "$LOCAL_MODEL" >>"$LOGS/ollama.log" 2>&1
   [ "$LOCAL_MODEL" != "qwen3:4b" ] && ollama list 2>/dev/null | grep -q "^qwen3:4b" && ollama rm qwen3:4b >>"$LOGS/ollama.log" 2>&1
  ) </dev/null >/dev/null 2>&1 &
fi

pkill -f "uvicorn app.main:app" 2>/dev/null || true
sleep 1
cd "$ROOT/backend"
setsid nohup .venv/bin/python -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" \
  >"$LOGS/server.out.log" 2>"$LOGS/server.log" < /dev/null &

for _ in $(seq 1 60); do
  curl -s -m 2 "http://127.0.0.1:$PORT/api/health" >/dev/null && break
  sleep 1
done

# Make the link openable without a GitHub login (the website still asks for its own password).
if [ -n "${CODESPACE_NAME:-}" ] && command -v gh >/dev/null 2>&1; then
  gh codespace ports visibility "$PORT:public" -c "$CODESPACE_NAME" >/dev/null 2>&1 || true
fi

# Keep the website up to date with GitHub while the codespace runs (scripts/codespace-autoupdate.sh).
# Set AUTOUPDATE=0 as a Codespaces variable to turn it off.
if [ -z "${AIVG_FROM_AUTOUPDATE:-}" ] && [ "${AUTOUPDATE:-1}" != 0 ]; then
  setsid nohup bash "$ROOT/scripts/codespace-autoupdate.sh" >/dev/null 2>&1 < /dev/null &
fi

PW=$(grep -E '^APP_PASSWORD=' "$ROOT/backend/.env" 2>/dev/null | cut -d= -f2-)
if [ -n "${CODESPACE_NAME:-}" ]; then
  URL="https://$CODESPACE_NAME-$PORT.${GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN:-app.github.dev}"
else
  URL="http://localhost:$PORT"
fi
if [ -n "$PW" ]; then
  printf '%s\nPassword: %s\n' "$URL" "$PW" > "$ROOT/LINK-WEBSITE.txt"
  printf '\n\033[32m  WEBSITE:  %s\n  Password: %s\033[0m\n  (also saved in LINK-WEBSITE.txt)\n\n' "$URL" "$PW"
else
  printf '%s\n(no password)\n' "$URL" > "$ROOT/LINK-WEBSITE.txt"
  printf '\n\033[32m  WEBSITE:  %s\033[0m\n  No password: anyone with this link can use the website.\n  (link also saved in LINK-WEBSITE.txt)\n\n' "$URL"
fi
