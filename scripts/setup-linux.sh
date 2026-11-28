#!/usr/bin/env bash
# AI Video Generator - setup for Linux (GitHub Codespaces, Ubuntu/Debian servers).
# Runs automatically when a Codespace is created. Safe to run again: it only installs what is missing.
#   --no-whisper   skip downloading the Whisper model now (it is then downloaded on the first video)
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1
NO_WHISPER=0
for a in "$@"; do [ "$a" = "--no-whisper" ] && NO_WHISPER=1; done

cyan() { printf '\033[36m%s\033[0m\n' "$1"; }
green() { printf '\033[32m%s\033[0m\n' "$1"; }
step() { echo; cyan "== $1"; }
fail() { echo; printf '\033[31mSETUP STOPPED: %s\033[0m\n' "$1"; exit 1; }

SUDO=""
[ "$(id -u)" != 0 ] && command -v sudo >/dev/null 2>&1 && SUDO="sudo"

step '1/5 System tools (FFmpeg and the libraries headless Chrome needs)'
command -v apt-get >/dev/null 2>&1 || fail 'This setup needs a Debian/Ubuntu system (apt-get).'
# Some base images (e.g. the devcontainers Python image) ship a Yarn apt source whose signing key has
# expired, which makes "apt-get update" fail. Yarn is not needed here, so drop that source.
for f in /etc/apt/sources.list.d/yarn*.list /etc/apt/sources.list.d/yarn*.sources; do
  [ -e "$f" ] && $SUDO rm -f "$f"
done
# A broken third-party source must not stop setup: the packages below come from the main repositories.
$SUDO apt-get update -qq || echo '  [!] apt-get update reported errors; continuing with the main package sources.'
# libasound2 is called libasound2t64 on Ubuntu 24.04+.
ASOUND=libasound2
apt-cache show libasound2t64 >/dev/null 2>&1 && ASOUND=libasound2t64
DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y -qq --no-install-recommends \
  ffmpeg ca-certificates curl \
  libnss3 libdbus-1-3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libxkbcommon0 \
  libxcomposite1 libxdamage1 libxfixes3 libxrandr2 libgbm1 "$ASOUND" libpango-1.0-0 \
  libcairo2 fonts-liberation fonts-noto-color-emoji >/dev/null || fail 'Installing system packages failed.'
command -v node >/dev/null 2>&1 || fail 'Node.js is missing (install Node.js 20 or newer).'
green '  [ok] FFmpeg, Chrome libraries, Node.js'

step '2/5 Python packages (backend)'
PYBIN="$(command -v python3.12 || command -v python3)"
[ -n "$PYBIN" ] || fail 'Python 3 is missing.'
# Debian/Ubuntu ship Python without "venv"/"ensurepip"; install it for the Python that is used.
if ! "$PYBIN" -c 'import ensurepip, venv' >/dev/null 2>&1; then
  PYVER="$("$PYBIN" -c 'import sys; print(f"{sys.version_info[0]}.{sys.version_info[1]}")')"
  DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y -qq "python${PYVER}-venv" >/dev/null 2>&1 \
    || DEBIAN_FRONTEND=noninteractive $SUDO apt-get install -y -qq python3-venv >/dev/null 2>&1
  "$PYBIN" -c 'import ensurepip, venv' >/dev/null 2>&1 || fail "Python venv could not be installed (python${PYVER}-venv)."
fi
# A half-created environment from an earlier failed run is removed and made again.
if [ -d backend/.venv ] && ! backend/.venv/bin/python -m pip --version >/dev/null 2>&1; then
  rm -rf backend/.venv
fi
[ -x backend/.venv/bin/python ] || "$PYBIN" -m venv backend/.venv || fail 'Could not create the Python environment.'
PY="$ROOT/backend/.venv/bin/python"
"$PY" -m pip install --upgrade pip --quiet
"$PY" -m pip install -r backend/requirements.txt --quiet || fail 'Installing the Python packages failed.'
green '  [ok] Python packages'

step '3/5 Video renderer (Remotion) and website'
bash "$ROOT/scripts/deps-linux.sh" || fail 'Installing the renderer/website packages failed.'
(cd renderer && node -e "import('@remotion/renderer').then(m => m.ensureBrowser()).then(() => console.log('  [ok] headless browser ready'))") \
  || fail 'Downloading the headless browser failed.'
(cd frontend && npm run build >/dev/null) || fail 'Building the website failed.'
green '  [ok] Renderer and website'

step '4/5 Speech-to-text model (Whisper, about 500 MB)'
mkdir -p storage/models
if [ "$NO_WHISPER" = 1 ]; then
  echo '  Skipped: it is downloaded when the first video is made.'
else
  "$PY" -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='$ROOT/storage/models'); print('  [ok] Whisper model ready')" \
    || fail 'Downloading the Whisper model failed.'
fi

step '5/5 Settings'
if [ ! -f backend/.env ]; then
  if [ -f backend/.env.example ]; then
    cp backend/.env.example backend/.env
  else
    printf '# Website password. Leave empty for no password.\nAPP_PASSWORD=\n' > backend/.env
  fi
  echo '  Created backend/.env (no password by default).'
fi
echo '  Ollama (local AI) is not installed here: scenes are planned with simple rules. Videos still work.'

echo
green '  ============================================================'
green '   SETUP COMPLETE'
green '   Start the website with:  bash scripts/start-linux.sh'
green '  ============================================================'
