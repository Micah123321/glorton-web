#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
TOOL_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
COFFEE_ROOT=$(mktemp -d /var/tmp/glorton-coffee-XXXXXX)
mkdir -p "$COFFEE_ROOT/project" "$SOURCE/artifacts/coffee-verification"
(cd "$SOURCE" && tar --exclude=.git --exclude=.local --exclude=.wrangler --exclude=wrangler.local.jsonc --exclude=wrangler.local.json --exclude='.env*' --exclude='.dev.vars*' --exclude=node_modules --exclude=dist --exclude=artifacts --exclude=.verification --exclude=.reference --exclude=test-results --exclude=playwright-report -cf - .) | (cd "$COFFEE_ROOT/project" && tar -xf -)
mkdir -p "$COFFEE_ROOT/project/node_modules"
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$TOOL_ROOT/fonts" /usr/local/share/fonts --ro-bind "$TOOL_ROOT/runtime" /runtime --ro-bind "$TOOL_ROOT/manual-browser" /manual-browser --bind "$COFFEE_ROOT/project" /work --ro-bind "$TOOL_ROOT/project/node_modules" /work/node_modules --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell --setenv CI 1 --chdir /work /bin/sh scripts/inside-coffee-isolation.sh > "$COFFEE_ROOT/verification.log" 2>&1
RESULT=$?
set -e
cp "$COFFEE_ROOT/verification.log" "$SOURCE/artifacts/coffee-verification/verification.log"
cp -r "$COFFEE_ROOT/project/artifacts/." "$SOURCE/artifacts/coffee-verification/"
if [ -d "$COFFEE_ROOT/project/test-results" ]; then cp -r "$COFFEE_ROOT/project/test-results" "$SOURCE/artifacts/coffee-verification/"; fi
printf 'Coffee task snapshot: %s
' "$COFFEE_ROOT"
tail -n 45 "$COFFEE_ROOT/verification.log"
exit "$RESULT"
