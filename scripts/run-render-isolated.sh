#!/bin/sh
set -eu
RUNTIME_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify-98DBBi}
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
TASK_ROOT=$(mktemp -d /var/tmp/glorton-render-XXXXXX)
mkdir -p "$TASK_ROOT/project" "$SOURCE/.verification/render-isolated"
cp -al "$RUNTIME_ROOT/project/node_modules" "$TASK_ROOT/project/node_modules"
(cd "$SOURCE" && tar --exclude=.git --exclude=.local --exclude=.wrangler --exclude=wrangler.local.jsonc --exclude='.env*' --exclude='.dev.vars*' --exclude=node_modules --exclude=artifacts --exclude=.verification --exclude=.reference --exclude=dist --exclude=test-results --exclude=playwright-report -cf - .) | (cd "$TASK_ROOT/project" && tar -xf -)
set +e
bwrap --unshare-all --die-with-parent --new-session --clearenv --ro-bind /usr /usr --ro-bind /lib /lib --ro-bind /lib64 /lib64 --symlink usr/bin /bin --ro-bind /etc/ld.so.cache /etc/ld.so.cache --ro-bind "$RUNTIME_ROOT/runtime" /runtime --bind "$TASK_ROOT/project" /work --proc /proc --dev /dev --tmpfs /tmp --dir /tmp/home --setenv PATH /runtime/bin:/usr/bin:/bin --setenv HOME /tmp/home --setenv CI 1 --chdir /work /bin/sh scripts/inside-render-isolation.sh > "$TASK_ROOT/results.log" 2>&1
RESULT=$?
set -e
cp "$TASK_ROOT/results.log" "$SOURCE/.verification/render-isolated/results.log"
printf 'ISOLATION_RUN=%s
' "$TASK_ROOT"
tail -65 "$TASK_ROOT/results.log"
exit "$RESULT"
