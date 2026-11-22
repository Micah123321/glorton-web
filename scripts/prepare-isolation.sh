#!/bin/sh
set -eu
TASK_ROOT=${ARENA_ISOLATION_ROOT:-/var/tmp/glorton-verify}
SOURCE=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
command -v bwrap >/dev/null
mkdir -p "$TASK_ROOT/runtime" "$TASK_ROOT/project" "$TASK_ROOT/browsers" "$TASK_ROOT/manual-browser" "$TASK_ROOT/fonts" "$SOURCE/artifacts"
printf '%s' "$TASK_ROOT" > "$SOURCE/artifacts/isolation-root.txt"
if [ ! -x "$TASK_ROOT/runtime/bin/node" ]; then
 curl -fL --retry 2 https://nodejs.org/dist/v22.22.0/node-v22.22.0-linux-x64.tar.gz -o "$TASK_ROOT/node.tar.gz"
 tar -xzf "$TASK_ROOT/node.tar.gz" -C "$TASK_ROOT/runtime" --strip-components=1
fi
(cd "$SOURCE" && tar --exclude=.git --exclude=.local --exclude=.wrangler --exclude=wrangler.local.jsonc --exclude=wrangler.local.json --exclude='.env*' --exclude='.dev.vars*' --exclude=node_modules --exclude=dist --exclude=artifacts --exclude=.reference --exclude=test-results --exclude=playwright-report -cf - .) | (cd "$TASK_ROOT/project" && tar -xf -)
if [ -f /mnt/c/Windows/Fonts/msyh.ttc ]; then cp /mnt/c/Windows/Fonts/msyh.ttc "$TASK_ROOT/fonts/"; fi
export PATH="$TASK_ROOT/runtime/bin:/usr/bin:/bin"
cd "$TASK_ROOT/project"
npm ci --no-audit --no-fund
PLAYWRIGHT_BROWSERS_PATH="$TASK_ROOT/browsers" npx playwright install chromium
printf '
ISOLATION_READY=%s
' "$TASK_ROOT"
