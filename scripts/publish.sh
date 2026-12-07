#!/usr/bin/env bash
# Write this week's capacity report into this repo, commit it, and push. The push starts the Pages
# workflow, which publishes it.
# Usage: scripts/publish.sh
# Env: LOTUS_API (node RPC), NO_PUSH=1 (skip the push), WAIT_SYNC=<minutes> (first wait that long
# for the node to come up and sync; needs the node on this host).
set -euo pipefail

REPO=$(cd "$(dirname "$0")/.." && pwd)
lotus=main-lotus
started=$(date +%s)

# One run at a time.
exec 9>"$REPO/.git/publish.lock"
flock -n 9 || { echo "another publish is running" >&2; exit 1; }

# Only the report's own files are committed here; anything else on disk is not this script's to touch.
if [ -n "$(git -C "$REPO" status --porcelain)" ]; then
  echo "$REPO has uncommitted changes" >&2
  exit 1
fi

push() {
  if [ "${NO_PUSH:-}" = 1 ]; then
    echo "push skipped (NO_PUSH=1)"
  else
    git -C "$REPO" push --quiet origin HEAD:main
    echo "published $(git -C "$REPO" log -1 --format='%h %s')"
  fi
}

# Hand-written posts and template changes are pushed from elsewhere, so take them in first. A report
# commit that an earlier run could not push is replayed on top and goes out now.
git -C "$REPO" pull --quiet --rebase origin main
if [ -n "$(git -C "$REPO" log --oneline origin/main..HEAD)" ]; then
  echo "pushing what an earlier run left behind"
  push
fi

# Right after boot the node is still starting or syncing. Wait with its own CLI: wait-api until it
# answers, then sync wait until its head is current. sync wait redraws its progress 4 times a second,
# so its output is dropped. timeout ends both, the whole process group, when the time is up.
if [ -n "${WAIT_SYNC:-}" ]; then
  export LOTUS_PATH=${LOTUS_PATH:-/opt/filecoin/run/$lotus}
  echo "waiting up to $WAIT_SYNC min for $lotus to sync"
  if ! timeout "${WAIT_SYNC}m" bash -c '"$0" wait-api --timeout "$1" && "$0" sync wait' \
      "${LOTUS_BIN:-/opt/filecoin/bin/$lotus}" "${WAIT_SYNC}m" >/dev/null; then
    echo "$lotus not up and synced after $WAIT_SYNC min" >&2
    exit 1
  fi
  echo "$lotus synced after $(($(date +%s) - started))s"
fi

# Refuses, and nothing below runs, if this week already has an issue.
node "$REPO/reports/capacity.mjs" --publish

git -C "$REPO" add data/capacity posts
git -C "$REPO" commit --quiet -m "Capacity report, week $(date -u +'%V %G')"
push
echo "done in $(($(date +%s) - started))s"
