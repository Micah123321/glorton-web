#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
TOOLS_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
TASK_ROOT=$(mktemp -d /var/tmp/glorton-leaderboard-tools-XXXXXX)
mkdir -p "$TASK_ROOT/project"
cp "$SOURCE/package.json" "$SOURCE/package-lock.json" "$TASK_ROOT/project/"
PATH="$TOOLS_ROOT/runtime/bin:/usr/bin:/bin" npm ci --prefix "$TASK_ROOT/project" --cache "$TASK_ROOT/npm-cache" --userconfig /dev/null --no-audit --no-fund
printf '%s' "$TASK_ROOT" > "$SOURCE/.verification/leaderboard-tool-root.txt"
printf 'LEADERBOARD_TOOL_ROOT=%s\n' "$TASK_ROOT"
