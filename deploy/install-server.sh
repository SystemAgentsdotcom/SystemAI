#!/usr/bin/env bash
# Installs and starts AI Video Generator on a fresh Ubuntu/Debian server (x86-64 or ARM64).
# Run it from the project folder on the server:
#   sudo bash deploy/install-server.sh                 # http://SERVER-IP:8000
#   sudo bash deploy/install-server.sh --https         # https://<ip>.sslip.io (free name + certificate)
#   sudo bash deploy/install-server.sh --https --domain video.example.com
# Running it again updates the app (rebuild + restart) and keeps videos, settings and AI models.
set -euo pipefail

HTTPS=0
DOMAIN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --https) HTTPS=1 ;;
    --domain) DOMAIN="${2:-}"; HTTPS=1; shift ;;
    *) echo "Unknown option: $1"; exit 2 ;;
  esac
  shift
done

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
say() { printf '\n\033[36m==> %s\033[0m\n' "$1"; }

[ "$(id -u)" = 0 ] || { echo "Run with sudo: sudo bash deploy/install-server.sh"; exit 1; }

# 1. Docker (official free Docker Engine).
if ! command -v docker >/dev/null 2>&1; then
  say "Installing Docker"
  curl -fsSL https://get.docker.com | sh
fi
systemctl enable --now docker >/dev/null 2>&1 || true

# 2. Swap, so the AI model and video rendering don't crash a server with little memory.
MEM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$MEM_MB" -lt 12000 ] && ! swapon --show | grep -q .; then
  say "Adding 4 GB swap (server has ${MEM_MB} MB memory)"
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# 3. Settings (.env). A random password is generated the first time.
if [ ! -f .env ]; then
  say "Creating settings (.env)"
  cp deploy/.env.example .env
  PW=$(python3 -c 'import secrets, string; print("".join(secrets.choice(string.ascii_letters + string.digits) for _ in range(16)))' 2>/dev/null || openssl rand -hex 8)
  sed -i "s/^APP_PASSWORD=.*/APP_PASSWORD=$PW/" .env
  CORES=$(nproc)
  echo "REMOTION_CONCURRENCY=$(( CORES > 2 ? CORES - 1 : 1 ))" >> .env
fi
set_env() { grep -q "^$1=" .env && sed -i "s|^$1=.*|$1=$2|" .env || echo "$1=$2" >> .env; }

PUBLIC_IP=$(curl -fsS -4 -m 10 https://api.ipify.org || hostname -I | awk '{print $1}')
if [ "$HTTPS" = 1 ]; then
  [ -n "$DOMAIN" ] || DOMAIN="$(echo "$PUBLIC_IP" | tr . -).sslip.io"
  set_env DOMAIN "$DOMAIN"
  set_env APP_BIND 127.0.0.1
  set_env FORWARDED_ALLOW_IPS '*'
fi

# 4. Open the firewall ports (Ubuntu's ufw and the iptables rules Oracle Cloud images ship with).
PORTS="8000"
[ "$HTTPS" = 1 ] && PORTS="80 443"
for p in $PORTS; do
  if command -v ufw >/dev/null 2>&1 && ufw status | grep -q active; then ufw allow "$p/tcp" >/dev/null; fi
  if command -v iptables >/dev/null 2>&1 && iptables -L INPUT -n | grep -q REJECT; then
    iptables -C INPUT -p tcp --dport "$p" -j ACCEPT 2>/dev/null || iptables -I INPUT 5 -p tcp --dport "$p" -j ACCEPT
  fi
done
if command -v netfilter-persistent >/dev/null 2>&1; then netfilter-persistent save >/dev/null 2>&1 || true; fi

# 5. Build and start.
say "Building and starting (first time: 10-20 minutes)"
PROFILE=()
[ "$HTTPS" = 1 ] && PROFILE=(--profile https)
docker compose "${PROFILE[@]}" up -d --build --remove-orphans

say "Waiting for the website"
for _ in $(seq 1 90); do
  docker compose exec -T app python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:7860/api/health', timeout=3)" >/dev/null 2>&1 && break
  sleep 2
done

PW=$(grep -E '^APP_PASSWORD=' .env | cut -d= -f2-)
URL="http://$PUBLIC_IP:8000"
[ "$HTTPS" = 1 ] && URL="https://$DOMAIN"
printf '\n\033[32m  Website:  %s\n  Password: %s\033[0m\n' "$URL" "$PW"
echo "  The AI models download in the background (a few GB): docker compose logs -f ollama-pull"
echo "  Until they are ready, scenes are planned with simple rules."
echo "  Cloud firewall: also allow TCP port(s) $PORTS in your provider's console (e.g. Oracle: VCN security list)."
