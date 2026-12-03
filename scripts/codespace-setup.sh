#!/usr/bin/env bash
# One-time setup inside GitHub Codespaces (runs automatically when the codespace is created).
# Safe to run again: bash scripts/codespace-setup.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
LOGS="$ROOT/storage/logs"
mkdir -p "$LOGS" storage/models
step() { printf '\n\033[36m== %s\033[0m\n' "$1"; }

step "1/6 System tools (FFmpeg + libraries for headless Chrome)"
# The default Codespaces image ships a Yarn package source whose signing key has expired, which makes
# "apt-get update" fail. Yarn is not needed here, so that source is dropped; other failures are reported
# but do not stop the setup (the lists that did refresh are still used).
sudo rm -f /etc/apt/sources.list.d/yarn.list /etc/apt/sources.list.d/yarn*.list
sudo apt-get update -qq || echo "  (some package sources could not be refreshed; continuing)"
# Package names differ between Debian/Ubuntu releases (Ubuntu 24.04 adds a "t64" suffix to some),
# so each library is installed under whichever name this system has.
PKGS="ffmpeg zstd curl libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0
  libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 libasound2 libpango-1.0-0 libcairo2
  fonts-liberation fonts-noto-color-emoji"
WANT=""
for p in $PKGS; do
  if apt-cache show "${p}t64" >/dev/null 2>&1; then WANT="$WANT ${p}t64"
  elif apt-cache show "$p" >/dev/null 2>&1; then WANT="$WANT $p"
  else echo "  (skipping $p: not available here)"; fi
done
sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq --no-install-recommends $WANT >/dev/null

step "2/6 Python packages"
# Some images ship Python without venv/ensurepip: install it for the Python that is used.
if ! python3 -c 'import ensurepip, venv' >/dev/null 2>&1; then
  PYVER=$(python3 -c 'import sys; print(f"{sys.version_info[0]}.{sys.version_info[1]}")')
  sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq "python${PYVER}-venv" >/dev/null 2>&1 \
    || sudo env DEBIAN_FRONTEND=noninteractive apt-get install -y -qq python3-venv >/dev/null
fi
# A half-created environment from an earlier failed run is made again.
if [ -d backend/.venv ] && ! backend/.venv/bin/python -m pip --version >/dev/null 2>&1; then rm -rf backend/.venv; fi
[ -x backend/.venv/bin/python ] || python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -q --upgrade pip
backend/.venv/bin/python -m pip install -q -r backend/requirements.txt

step "3/6 Video renderer and website"
(cd renderer && npm ci --no-audit --no-fund --loglevel=error)
(cd renderer && node -e "import('@remotion/renderer').then(m => m.ensureBrowser())")
(cd frontend && npm ci --no-audit --no-fund --loglevel=error && npm run build >/dev/null)
git rev-parse HEAD > storage/.built-commit 2>/dev/null || true

step "4/6 Speech-to-text model (Whisper) and depth model (property tours)"
backend/.venv/bin/python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='$ROOT/storage/models')"
[ -f storage/models/midas-small.onnx ] || curl -fsSL -o storage/models/midas-small.onnx \
  https://github.com/isl-org/MiDaS/releases/download/v2_1/model-small.onnx

step "5/6 Local AI (Ollama) and the scene-planning model (about 2.5 GB)"
# Optional: without it the website still works (scenes are planned with simple rules, no "Ask AI").
install_ai() {
  command -v ollama >/dev/null 2>&1 || curl -fsSL https://ollama.com/install.sh | sh || return 1
  if ! curl -s -m 2 http://127.0.0.1:11434/api/version >/dev/null; then
    setsid nohup ollama serve >"$LOGS/ollama.log" 2>&1 < /dev/null &
    for _ in $(seq 1 30); do curl -s -m 2 http://127.0.0.1:11434/api/version >/dev/null && break; sleep 1; done
  fi
  ollama pull granite4.2:3b
}
install_ai || echo "  [!] The local AI could not be installed; the website works without it (run setup again to retry)."

step "6/6 Settings"
[ -f backend/.env ] || cp backend/.env.example backend/.env
# No website password by default (anyone with the link can use it). To require one, add a Codespaces
# secret named APP_PASSWORD (GitHub > Settings > Codespaces > Secrets) or set APP_PASSWORD in backend/.env.
if [ -n "${APP_PASSWORD:-}" ] && ! grep -qE '^APP_PASSWORD=.+' backend/.env; then
  if grep -q '^APP_PASSWORD=' backend/.env; then
    sed -i "s/^APP_PASSWORD=.*/APP_PASSWORD=$APP_PASSWORD/" backend/.env
  else
    echo "APP_PASSWORD=$APP_PASSWORD" >> backend/.env
  fi
fi
touch storage/.password-default-off
for kv in WHISPER_LANGUAGE=en REMOTION_CONCURRENCY=3 JOB_RETENTION_DAYS=14 MIN_FREE_DISK_MB=1500; do
  grep -q "^${kv%%=*}=" backend/.env || echo "$kv" >> backend/.env
done
printf '\n\033[32mSetup finished. Starting the website...\033[0m\n'
# The start command of the codespace can run before this setup is done; start the website here too.
bash "$ROOT/scripts/codespace-start.sh"
