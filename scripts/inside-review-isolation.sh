#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
node scripts/source-manifest.mjs --verification --config wrangler.jsonc
if [ "${1:-all}" = input ]; then node --import tsx --test src/input.test.ts src/touch-input.test.ts src/super-input.test.ts src/p1-input.test.ts src/modern-attacks.test.ts; exit 0; fi
node node_modules/typescript/bin/tsc --noEmit
if [ "${1:-all}" = all ] || [ "${1:-all}" = logic ]; then node --import tsx --test src/game/*.test.ts src/*.test.ts worker/*.test.ts scripts/*.test.mjs; fi
if [ "${1:-all}" = logic ]; then exit 0; fi
node node_modules/vite/bin/vite.js build --configLoader runner
node node_modules/wrangler/bin/wrangler.js d1 migrations apply glorton-leaderboard --local --persist-to /tmp/review-d1
node node_modules/wrangler/bin/wrangler.js dev --local --persist-to /tmp/review-d1 --port 8787 > artifacts/worker.log 2>&1 &
WORKER_PID=$!
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
WEB_PID=$!
node node_modules/vite/bin/vite.js preview --configLoader runner --host 127.0.0.1 --port 5174 --strictPort > artifacts/preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$WORKER_PID" "$WEB_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>Promise.all([8787,5173,5174].map(p=>fetch("http://127.0.0.1:"+p+(p===8787?"/api/leaderboard":"/")).then(r=>{if(!r.ok)throw Error(r.status)}))).catch(()=>{if(++n>120)process.exit(1);setTimeout(check,250)});check();'
if [ "${1:-all}" = d1 ]; then
 node node_modules/@playwright/test/cli.js test endurance-d1.spec.ts player-profile.spec.ts --forbid-only
else
 node node_modules/@playwright/test/cli.js test --forbid-only
fi
