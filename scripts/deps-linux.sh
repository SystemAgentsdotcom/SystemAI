#!/usr/bin/env bash
# Installs the renderer and website Node packages when package-lock.json changed since the last install
# (for example after pulling a new version that added a package). Fast no-op otherwise.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

for dir in renderer frontend; do
  lock="$ROOT/$dir/package-lock.json"
  stamp="$ROOT/$dir/node_modules/.aivg-lock-hash"
  want="$(sha256sum "$lock" | cut -d' ' -f1)"
  if [ "$(cat "$stamp" 2>/dev/null)" != "$want" ]; then
    echo "  Installing $dir packages..."
    (cd "$ROOT/$dir" && npm ci --no-audit --no-fund --loglevel=error) || exit 1
    printf '%s' "$want" > "$stamp"
    # The website must be rebuilt with the new packages.
    [ "$dir" = frontend ] && rm -rf "$ROOT/frontend/out"
  fi
done
exit 0
