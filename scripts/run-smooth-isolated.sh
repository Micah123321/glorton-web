#!/bin/sh
set -eu
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
TOOLS_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
CHECK_ROOT=$(mktemp -d /var/tmp/glorton-smooth-XXXXXX)
MODE=${1:-7}
REPORT="$SOURCE/artifacts/smooth-verification/$MODE"
mkdir -p "$CHECK_ROOT/project" "$REPORT"
cp -al "$TOOLS_ROOT/project/node_modules" "$CHECK_ROOT/project/node_modules"
(cd "$SOURCE" && tar --exclude=.git --exclude=.local --exclude=.wrangler --exclude=wrangler.local.jsonc --exclude=wrangler.local.json --exclude='.env*' --exclude='.dev.vars*' --exclude=node_modules --exclude=dist --exclude=artifacts --exclude=.verification --exclude=.reference --exclude=.local --exclude=.wrangler --exclude=test-results --exclude=playwright-report --exclude=.env --exclude='.env.*' --exclude='.dev.vars*' -cf - .) | (cd "$CHECK_ROOT/project" && tar -xf -)
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$TOOLS_ROOT/fonts" /usr/local/share/fonts --ro-bind "$TOOLS_ROOT/runtime" /runtime --ro-bind "$TOOLS_ROOT/manual-browser" /manual-browser --bind "$CHECK_ROOT/project" /work --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv ARENA_BROWSER /manual-browser/chrome-headless-shell-linux64/chrome-headless-shell --setenv ARENA_UNIT_ONLY "$MODE" --setenv CI 1 --chdir /work /bin/sh scripts/inside-isolation.sh > "$CHECK_ROOT/verification.log" 2>&1
RESULT=$?
set -e
cp "$CHECK_ROOT/verification.log" "$REPORT/verification.log"
cp -r "$CHECK_ROOT/project/artifacts/." "$REPORT/"
if [ -d "$CHECK_ROOT/project/test-results" ]; then cp -r "$CHECK_ROOT/project/test-results" "$REPORT/"; fi
printf 'SMOOTH_SNAPSHOT=%s\n' "$CHECK_ROOT"
tail -n 40 "$CHECK_ROOT/verification.log"
exit "$RESULT"
