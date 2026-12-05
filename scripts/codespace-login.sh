#!/usr/bin/env bash
# Runs in its own terminal ("Start website + keep awake") every time the codespace is opened
# (.vscode/tasks.json), in this order:
#   1. check GitHub for a new version and install it (packages + website rebuild when the code changed)
#   2. start the website (left running when it is already up and up to date, so nobody is interrupted)
#   3. keep the codespace awake (scripts/codespace-keep-awake.sh)
# Run it by hand the same way:  bash scripts/codespace-login.sh
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

printf '\033[1mAI Video Generator: update, start the website, then keep the codespace awake\033[0m\n'

bash "$ROOT/scripts/codespace-start.sh" --if-needed

printf '\n\033[36m== Keeping the codespace awake\033[0m\n'
# The newest version of the keep-awake script (it may just have been updated).
exec bash "$ROOT/scripts/codespace-keep-awake.sh"
