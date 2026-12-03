#!/usr/bin/env bash
# Keeps a codespace from stopping by itself while people use the website.
# GitHub stops a codespace after its idle timeout, and visitors of the website do NOT count as activity;
# output in a terminal does. This script prints a line every few minutes, so the codespace stays on.
# It runs automatically in its own terminal ("Keep codespace awake") when the codespace opens
# (.vscode/tasks.json). Stop it any time with Ctrl+C in that terminal.
#
# Codespaces variables (github.com/settings/codespaces → Secrets and variables):
#   KEEP_AWAKE=0          turn it off
#   KEEP_AWAKE_HOURS=4    stop after this many hours (default 4; 0 = no limit). A video that is still
#                         being made is always finished first. Every running hour uses the free quota.
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
JOBS="$ROOT/storage/jobs"
EVERY=300
HOURS="${KEEP_AWAKE_HOURS:-4}"

if [ "${KEEP_AWAKE:-1}" = 0 ]; then
  echo "Keep awake is off (KEEP_AWAKE=0). The codespace stops after its idle timeout."
  exit 0
fi

# Only one copy may run.
mkdir -p "$ROOT/storage"
exec 9>"$ROOT/storage/.keep-awake.lock"
flock -n 9 || { echo "Keep awake is already running in another terminal."; exit 0; }

busy() {
  grep -lqsE '"status": *"(queued|processing)"' "$JOBS"/*/job.json 2>/dev/null
}

START=$(date +%s)
if [ "$HOURS" = 0 ]; then
  echo "Keeping the codespace awake with no time limit. Press Ctrl+C to stop."
else
  echo "Keeping the codespace awake for $HOURS hours (longer while a video is being made). Press Ctrl+C to stop."
fi
while true; do
  echo "$(TZ="${TZ:-Asia/Jakarta}" date '+%Y-%m-%d %H:%M')  codespace awake"
  if [ "$HOURS" != 0 ] && [ $(( $(date +%s) - START )) -ge $(( HOURS * 3600 )) ] && ! busy; then
    echo "Time limit reached ($HOURS hours). The codespace now stops after its normal idle timeout."
    exit 0
  fi
  sleep "$EVERY"
done
