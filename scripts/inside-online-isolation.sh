#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
MODE=${1:-focused}
CONFIG=${2:-wrangler.jsonc}
RUN_ID=${3:?Missing isolated run identity}
node scripts/verification-manifest.mjs begin "$MODE" "$CONFIG" "$RUN_ID"
node scripts/verification-manifest.mjs stage typecheck
node scripts/verification-manifest.mjs stage unit
if [ "$MODE" = logic ]; then node scripts/verification-manifest.mjs finish; exit 0; fi
node scripts/verification-manifest.mjs stage build
node scripts/verification-manifest.mjs stage migrate
node scripts/wrangler.mjs dev --local --persist-to /tmp/online-d1 --port 8787 --config "$CONFIG" > artifacts/worker.log 2>&1 &
WORKER_PID=$!
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
WEB_PID=$!
node node_modules/vite/bin/vite.js preview --configLoader runner --host 127.0.0.1 --port 5174 --strictPort > artifacts/preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$WORKER_PID" "$WEB_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node scripts/verification-manifest.mjs stage ready
node scripts/verification-manifest.mjs stage browser-plan
node scripts/verification-manifest.mjs stage browser
node scripts/verification-manifest.mjs finish
