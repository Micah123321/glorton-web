#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
TOOL_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
ROCKET_ROOT=$(mktemp -d /var/tmp/glorton-rocket-XXXXXX)
mkdir -p "$ROCKET_ROOT/project" "$SOURCE/artifacts/peach-rocket-verification"
(cd "$SOURCE" && tar --exclude=.git --exclude=.local --exclude=.wrangler --exclude=wrangler.local.jsonc --exclude=wrangler.local.json --exclude='.env*' --exclude='.dev.vars*' --exclude=node_modules --exclude=dist --exclude=artifacts --exclude=.verification --exclude=.reference --exclude=test-results --exclude=playwright-report -cf - .) | (cd "$ROCKET_ROOT/project" && tar -xf -)
mkdir -p "$ROCKET_ROOT/project/node_modules"
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$TOOL_ROOT/fonts" /usr/local/share/fonts --ro-bind "$TOOL_ROOT/runtime" /runtime --ro-bind "$TOOL_ROOT/manual-browser" /manual-browser --bind "$ROCKET_ROOT/project" /work --ro-bind "$TOOL_ROOT/project/node_modules" /work/node_modules --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell --setenv CI 1 --chdir /work /bin/sh scripts/inside-rocket-isolation.sh > "$ROCKET_ROOT/verification.log" 2>&1
RESULT=$?
set -e
cp "$ROCKET_ROOT/verification.log" "$SOURCE/artifacts/peach-rocket-verification/verification.log"
cp -r "$ROCKET_ROOT/project/artifacts/." "$SOURCE/artifacts/peach-rocket-verification/"
if [ -d "$ROCKET_ROOT/project/test-results" ]; then cp -r "$ROCKET_ROOT/project/test-results" "$SOURCE/artifacts/peach-rocket-verification/"; fi
printf 'Rocket task snapshot: %s
' "$ROCKET_ROOT"
tail -n 45 "$ROCKET_ROOT/verification.log"
exit "$RESULT"
