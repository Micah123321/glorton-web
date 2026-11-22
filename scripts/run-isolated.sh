#!/bin/sh
set -eu
RUNTIME_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
TASK_ROOT=$(mktemp -d /var/tmp/glorton-verify-run-XXXXXX)
mkdir -p "$TASK_ROOT/project"
cp -al "$RUNTIME_ROOT/project/node_modules" "$TASK_ROOT/project/node_modules"
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
mkdir -p "$RUNTIME_ROOT/manual-browser" "$RUNTIME_ROOT/fonts"
BROWSER_PATH=/manual-browser/chrome-headless-shell-linux64/chrome-headless-shell
if [ ! -x "$RUNTIME_ROOT/manual-browser/chrome-headless-shell-linux64/chrome-headless-shell" ]; then
 BROWSER_PATH=$(cd "$TASK_ROOT/project" && PLAYWRIGHT_BROWSERS_PATH=/browsers "$RUNTIME_ROOT/runtime/bin/node" --input-type=module -e "import {chromium} from '@playwright/test';console.log(chromium.executablePath())")
fi
# Each run owns a disposable project: parallel checks never remove another run's files.
(cd "$SOURCE" && tar --exclude=.git --exclude=.local --exclude=.wrangler --exclude=wrangler.local.jsonc --exclude=wrangler.local.json --exclude='.env*' --exclude='.dev.vars*' --exclude=node_modules --exclude=artifacts --exclude=.verification --exclude=test-results --exclude=playwright-report -cf - .) | (cd "$TASK_ROOT/project" && tar -xf -)
mkdir -p "$TASK_ROOT/project/artifacts"
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv  --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin  --ro-bind /etc/fonts /etc/fonts --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$RUNTIME_ROOT/fonts" /usr/local/share/fonts  --ro-bind "$RUNTIME_ROOT/runtime" /runtime --ro-bind "$RUNTIME_ROOT/browsers" /browsers --ro-bind "$RUNTIME_ROOT/manual-browser" /manual-browser  --bind "$TASK_ROOT/project" /work --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home  --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home  --setenv ARENA_BROWSER "$BROWSER_PATH" --setenv PLAYWRIGHT_BROWSERS_PATH /browsers --setenv CI 1 --setenv ARENA_UNIT_ONLY "${1:-0}" --chdir /work  /bin/sh scripts/inside-isolation.sh > "$TASK_ROOT/verification.log" 2>&1
RESULT=$?
set -e
cp "$TASK_ROOT/verification.log" "$SOURCE/artifacts/isolated-verification.log"
cp -r "$TASK_ROOT/project/artifacts/." "$SOURCE/artifacts/"
if [ -d "$TASK_ROOT/project/test-results" ]; then cp -r "$TASK_ROOT/project/test-results" "$SOURCE/artifacts/isolated-test-results"; fi
printf 'ISOLATION_RUN=%s\n' "$TASK_ROOT"
cat "$TASK_ROOT/verification.log"
exit "$RESULT"
