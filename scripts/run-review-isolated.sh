#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
BASE=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
if [ -n "${ARENA_DEPENDENCIES:-}" ]; then
 DEPS=$ARENA_DEPENDENCIES
else
 TOOL_ROOT=$(cat "$SOURCE/.verification/leaderboard-tool-root.txt")
 DEPS="$TOOL_ROOT/project/node_modules"
fi
test -d "$DEPS"
MODE=${1:-all}
case "$MODE" in all|logic|input|browser|d1) ;; *) exit 2 ;; esac
OUT=${ARENA_REVIEW_OUTPUT:-"$SOURCE/artifacts/review-verification/$MODE"}
TASK=$(mktemp -d /var/tmp/glorton-fix-review-XXXXXX)
mkdir -p "$TASK/project/node_modules" "$OUT"
(cd "$SOURCE" && tar -cf - src public scripts tests worker migrations package.json package-lock.json tsconfig.json index.html playwright.config.ts vite.config.ts wrangler.jsonc) | (cd "$TASK/project" && tar -xf -)
printf '%s\n' "$TASK" > "$OUT/snapshot.txt"
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ssl/certs /etc/ssl/certs --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$BASE/fonts" /usr/local/share/fonts --ro-bind "$BASE/runtime" /runtime --ro-bind "$BASE/manual-browser" /manual-browser --bind "$TASK/project" /work --ro-bind "$DEPS" /work/node_modules --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv XDG_CONFIG_HOME /tmp/home/.config --setenv WRANGLER_SEND_METRICS false --setenv CI 1 --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell --chdir /work /bin/sh scripts/inside-review-isolation.sh "$MODE" > "$OUT/verification.log" 2>&1
RESULT=$?
set -e
if [ -d "$TASK/project/artifacts" ]; then cp -r "$TASK/project/artifacts/." "$OUT/"; fi
# Traces remain in the isolated snapshot; keep only compact diagnostics locally.
if [ -d "$TASK/project/test-results" ]; then (cd "$TASK/project" && tar --exclude='*.zip' -cf - test-results) | (cd "$OUT" && tar -xf -); fi
tail -n 65 "$OUT/verification.log"
exit "$RESULT"
