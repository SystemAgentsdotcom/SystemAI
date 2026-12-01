#!/usr/bin/env bash
# Keeps the website in a running codespace up to date with GitHub, without anyone clicking anything.
# Started in the background by scripts/codespace-start.sh. Every 2 minutes it asks GitHub whether
# there is newer code; if so, and no video is being made, it runs codespace-start.sh, which downloads
# the update, rebuilds what changed and restarts the website (about 1-3 minutes).
# Log: storage/logs/autoupdate.log
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
LOGS="$ROOT/storage/logs"
JOBS="$ROOT/storage/jobs"
mkdir -p "$LOGS"
CHECK_SECONDS="${AUTOUPDATE_SECONDS:-120}"

# Only one copy may run.
exec 9>"$ROOT/storage/.autoupdate.lock"
flock -n 9 || exit 0

log() { printf '%s  %s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$1" >>"$LOGS/autoupdate.log"; }

busy() {
  # True while a video is queued or being made (a restart would make it start over).
  grep -lqsE '"status": *"(queued|processing)"' "$JOBS"/*/job.json 2>/dev/null
}

WAITING=""
SKIP=""   # a GitHub version that could not be applied; not retried until GitHub has a newer one
log "Auto-update started (checks every $CHECK_SECONDS s)."
while true; do
  sleep "$CHECK_SECONDS"
  timeout 60 git -C "$ROOT" fetch -q 2>>"$LOGS/autoupdate.log" || continue
  LOCAL=$(git -C "$ROOT" rev-parse HEAD 2>/dev/null)
  REMOTE=$(git -C "$ROOT" rev-parse '@{u}' 2>/dev/null) || continue
  [ "$LOCAL" = "$REMOTE" ] && continue
  [ "$REMOTE" = "$SKIP" ] && continue
  # Only move forward to GitHub's version, never over local commits.
  git -C "$ROOT" merge-base --is-ancestor "$LOCAL" "$REMOTE" || { log "Local commits differ from GitHub; not updating."; SKIP="$REMOTE"; continue; }
  if busy; then
    [ "$WAITING" = "$REMOTE" ] || log "New version found; waiting for the current video to finish."
    WAITING="$REMOTE"; continue
  fi

  log "Updating to ${REMOTE:0:7}..."
  AIVG_FROM_AUTOUPDATE=1 bash "$ROOT/scripts/codespace-start.sh" >>"$LOGS/autoupdate.log" 2>&1
  if [ "$(git -C "$ROOT" rev-parse HEAD 2>/dev/null)" = "$REMOTE" ]; then
    log "Website updated to ${REMOTE:0:7}."
    # Continue with the newest version of this script.
    flock -u 9
    exec bash "$ROOT/scripts/codespace-autoupdate.sh"
  else
    log "Update to ${REMOTE:0:7} failed (see above); the previous version keeps running."
    SKIP="$REMOTE"
  fi
done
