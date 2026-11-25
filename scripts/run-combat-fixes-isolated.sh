#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
TOOL_ROOT=$(cat "$SOURCE/.verification/leaderboard-tool-root.txt")
BASE_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify-98DBBi}
TASK_ROOT=$(mktemp -d /var/tmp/glorton-combat-fixes-XXXXXX)
ARTIFACT_DIR="$SOURCE/artifacts/combat-fixes/${1:-focused}"
mkdir -p "$TASK_ROOT/project/node_modules" "$ARTIFACT_DIR"
(cd "$SOURCE" && tar -cf "$TASK_ROOT/source.tar" src public scripts/inside-combat-fixes-isolation.sh worker migrations package.json package-lock.json tsconfig.json index.html vite.config.ts wrangler.jsonc)
(cd "$TASK_ROOT/project" && tar -xf "$TASK_ROOT/source.tar")
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ssl/certs /etc/ssl/certs --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$BASE_ROOT/fonts" /usr/local/share/fonts --ro-bind "$BASE_ROOT/runtime" /runtime --ro-bind "$BASE_ROOT/manual-browser" /manual-browser --bind "$TASK_ROOT/project" /work --ro-bind "$TOOL_ROOT/project/node_modules" /work/node_modules --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv XDG_CONFIG_HOME /tmp/home/.config --setenv WRANGLER_SEND_METRICS false --setenv CI 1 --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell --chdir /work /bin/sh scripts/inside-combat-fixes-isolation.sh "${1:-focused}" > "$TASK_ROOT/verification.log" 2>&1
RESULT=$?
set -e
cp "$TASK_ROOT/verification.log" "$ARTIFACT_DIR/verification.log"
if [ -d "$TASK_ROOT/project/artifacts" ]; then cp -r "$TASK_ROOT/project/artifacts/." "$ARTIFACT_DIR/"; fi
if [ -d "$TASK_ROOT/project/test-results" ]; then cp -r "$TASK_ROOT/project/test-results" "$ARTIFACT_DIR/"; fi
printf 'Online snapshot: %s\n' "$TASK_ROOT"
tail -n 70 "$TASK_ROOT/verification.log"
exit "$RESULT"
