#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
TOOL_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
BALANCE_ROOT=$(mktemp -d /var/tmp/glorton-balance-validation-XXXXXX)
ARTIFACT_DIR="$SOURCE/artifacts/balance-verification"
if [ "${1:-all}" = focused ]; then ARTIFACT_DIR="$ARTIFACT_DIR/final"; fi
mkdir -p "$BALANCE_ROOT/project" "$ARTIFACT_DIR"
(cd "$SOURCE" && tar --exclude=.git --exclude=.local --exclude=.wrangler --exclude=wrangler.local.jsonc --exclude=wrangler.local.json --exclude='.env*' --exclude='.dev.vars*' --exclude=node_modules --exclude=dist --exclude=artifacts --exclude=.verification --exclude=.reference --exclude=test-results --exclude=playwright-report -cf - .) | (cd "$BALANCE_ROOT/project" && tar -xf -)
mkdir -p "$BALANCE_ROOT/project/node_modules"
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$TOOL_ROOT/fonts" /usr/local/share/fonts --ro-bind "$TOOL_ROOT/runtime" /runtime --ro-bind "$TOOL_ROOT/manual-browser" /manual-browser --bind "$BALANCE_ROOT/project" /work --ro-bind "$TOOL_ROOT/project/node_modules" /work/node_modules --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell --setenv CI 1 --chdir /work /bin/sh scripts/inside-balance-isolation.sh "${1:-all}" > "$BALANCE_ROOT/verification.log" 2>&1
RESULT=$?
set -e
cp "$BALANCE_ROOT/verification.log" "$ARTIFACT_DIR/verification.log"
cp -r "$BALANCE_ROOT/project/artifacts/." "$ARTIFACT_DIR/"
if [ -d "$BALANCE_ROOT/project/test-results" ]; then cp -r "$BALANCE_ROOT/project/test-results" "$ARTIFACT_DIR/"; fi
printf 'Balance snapshot: %s\n' "$BALANCE_ROOT"
tail -n 55 "$BALANCE_ROOT/verification.log"
exit "$RESULT"
