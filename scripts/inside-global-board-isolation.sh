#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
node scripts/source-manifest.mjs
node node_modules/typescript/bin/tsc --noEmit
node --import tsx --test src/leaderboard-rules.test.ts worker/index.test.ts worker/global-board.test.ts
node --import tsx --test --test-name-pattern="endurance|Endurance" src/game/engine.test.ts
if [ "${1:-focused}" = logic ]; then exit 0; fi
node node_modules/vite/bin/vite.js build --configLoader runner
node node_modules/wrangler/bin/wrangler.js d1 migrations apply glorton-leaderboard --local --persist-to /tmp/global-board-d1
node node_modules/wrangler/bin/wrangler.js dev --local --persist-to /tmp/global-board-d1 --port 8787 > artifacts/worker.log 2>&1 &
WORKER_PID=$!
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
WEB_PID=$!
node node_modules/vite/bin/vite.js preview --configLoader runner --host 127.0.0.1 --port 5174 --strictPort > artifacts/preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$WORKER_PID" "$WEB_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>Promise.all([fetch("http://127.0.0.1:8787/api/leaderboard?opponents=1&stage=rooftop&stocks=3&itemFrequency=3&starItems=false").then(r=>{if(!r.ok)throw Error(r.status)}),fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status)})]).catch(()=>{if(++n>120)process.exit(1);setTimeout(check,250)});check();'
if [ "${1:-focused}" = all ]; then node node_modules/@playwright/test/cli.js test global-leaderboard.spec.ts endurance-leaderboard.spec.ts endurance-d1.spec.ts endurance-retry.spec.ts online.spec.ts fullscreen.spec.ts; elif [ "${1:-focused}" = retry ]; then node node_modules/@playwright/test/cli.js test endurance-leaderboard.spec.ts --grep "mobile total board"; else node node_modules/@playwright/test/cli.js test global-leaderboard.spec.ts; fi
