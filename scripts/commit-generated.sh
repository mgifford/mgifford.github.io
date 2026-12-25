#!/usr/bin/env bash
# Commit and push generated files from a scheduled workflow.
#
# Usage: bash scripts/commit-generated.sh "commit message" path [path ...]
#
# Only the listed paths are committed. Build steps may also change tracked files
# that a job deliberately does not publish. Those are listed in the log, then set
# aside with --autostash, because `git pull --rebase` refuses to run while tracked
# files have unstaged changes.
set -euo pipefail

message="$1"
shift

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"

git add -- "$@"

if git diff --cached --quiet; then
  echo "No changes to commit"
  exit 0
fi

git commit -m "$message"

leftover="$(git status --short)"
if [ -n "$leftover" ]; then
  echo "Changed but not published by this job:"
  echo "$leftover"
fi

git pull --rebase --autostash origin master
git push origin HEAD:master
