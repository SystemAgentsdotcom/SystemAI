#!/usr/bin/env bash
# AI Video Generator - first-time setup for macOS (Apple Silicon or Intel).
# Run it with "Mac - 1 Setup (first time only).command". Safe to run again.
#   --no-vision    skip the optional 3.3 GB vision model (reference styles)
#   --unattended   no questions: vision model yes (unless --no-vision), Cloudflare Tunnel no
set -u

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT" || exit 1
NO_VISION=0
UNATTENDED=0
for a in "$@"; do
  case "$a" in
    --no-vision) NO_VISION=1 ;;
    --unattended) UNATTENDED=1 ;;
  esac
done

cyan() { printf '\033[36m%s\033[0m\n' "$1"; }
green() { printf '\033[32m%s\033[0m\n' "$1"; }
yellow() { printf '\033[33m%s\033[0m\n' "$1"; }
step() { echo; cyan "== $1"; }
fail() { echo; printf '\033[31mSETUP STOPPED: %s\033[0m\n' "$1"; yellow 'Fix the problem above, then run the setup again.'; exit 1; }

echo
cyan '  AI Video Generator - setup'
echo '  This installs the free tools the app needs. It takes 15-40 minutes depending on your internet.'

step 'Checking the Mac'
[ "$(uname)" = "Darwin" ] || fail 'This setup is for macOS. On Windows use the "Windows - 1 Setup" file.'
FREE_GB=$(df -g "$ROOT" | awk 'NR==2 {print $4}')
echo "  Free disk space: ${FREE_GB} GB (about 12 GB is needed)"
[ "${FREE_GB:-0}" -ge 10 ] || fail 'Not enough free disk space.'

step '1/6 Tools (Homebrew, Node.js, Python, FFmpeg, Ollama)'
load_brew() {
  if [ -x /opt/homebrew/bin/brew ]; then eval "$(/opt/homebrew/bin/brew shellenv)";
  elif [ -x /usr/local/bin/brew ]; then eval "$(/usr/local/bin/brew shellenv)"; fi
}
load_brew
if ! command -v brew >/dev/null 2>&1; then
  yellow '  Installing Homebrew (the Mac package manager). It will ask for your Mac login password.'
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)" || fail 'Homebrew could not be installed.'
  load_brew
  command -v brew >/dev/null 2>&1 || fail 'Homebrew is installed but not found. Close this window and run the setup again.'
fi
green '  [ok] Homebrew'
for pkg in node python@3.12 ffmpeg ollama; do
  if brew list --versions "$pkg" >/dev/null 2>&1; then
    green "  [ok] $pkg is installed"
  else
    yellow "  Installing $pkg..."
    brew install "$pkg" || fail "$pkg could not be installed."
    green "  [ok] $pkg installed"
  fi
done
PYBIN="$(brew --prefix python@3.12)/bin/python3.12"
[ -x "$PYBIN" ] || fail 'Python 3.12 was not found after installing it.'

step '2/6 Python packages (backend)'
[ -x backend/.venv/bin/python ] || "$PYBIN" -m venv backend/.venv || fail 'Could not create the Python environment.'
PY="$ROOT/backend/.venv/bin/python"
"$PY" -m pip install --upgrade pip --quiet
"$PY" -m pip install -r backend/requirements.txt --quiet || fail 'Installing the Python packages failed.'
green '  [ok] Python packages'

step '3/6 Video renderer (Remotion) and website'
(cd renderer && npm ci --no-audit --no-fund) || fail 'Installing the renderer packages failed.'
(cd renderer && node -e "import('@remotion/renderer').then(m => m.ensureBrowser()).then(() => console.log('  [ok] headless browser ready'))") || fail 'Downloading the headless browser failed.'
(cd frontend && npm ci --no-audit --no-fund && npm run build) || fail 'Building the website failed.'
green '  [ok] Renderer and website'

step '4/6 Speech-to-text model (Whisper, about 500 MB)'
mkdir -p storage/models
"$PY" -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8', download_root='$ROOT/storage/models'); print('  [ok] Whisper model ready')" \
  || fail 'Downloading the Whisper model failed.'

step '5/6 Local AI models (Ollama)'
if ! curl -s -m 2 http://127.0.0.1:11434/api/version >/dev/null; then
  (nohup ollama serve >/dev/null 2>&1 &)
  sleep 5
fi
echo '  Scene planner model qwen3:4b (2.5 GB)...'
ollama pull qwen3:4b || fail 'Downloading the scene planner model failed.'
if [ "$NO_VISION" = 0 ]; then
  if [ "$UNATTENDED" = 1 ]; then ANSWER=y; else read -r -p '  Also install the vision model for "Style from a reference video"? 3.3 GB (Y/n) ' ANSWER; fi
  case "$ANSWER" in
    [nN]*) ;;
    *) ollama pull qwen3-vl:4b || yellow '  [!] Vision model download failed; reference styles will use colours and pacing only.' ;;
  esac
fi
green '  [ok] AI models'

step '6/6 Settings'
if [ ! -f backend/.env ]; then
  cp backend/.env.example backend/.env
  echo '  Created backend/.env (no password by default).'
fi
if [ "$UNATTENDED" = 1 ]; then CLOUD=n; else read -r -p '  Install Cloudflare Tunnel so you can share an online link later? (y/N) ' CLOUD; fi
case "$CLOUD" in
  [yY]*) brew list --versions cloudflared >/dev/null 2>&1 || brew install cloudflared || yellow '  [!] Cloudflare Tunnel could not be installed.' ;;
esac

echo
green '  ============================================================'
green '   SETUP COMPLETE'
green '   Next: open "Mac - 2 Start Website.command"'
green '  ============================================================'
