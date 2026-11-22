#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
node scripts/source-manifest.mjs
node node_modules/typescript/bin/tsc --noEmit
if [ "${1:-all}" = probe ]; then node --import tsx scripts/probe-team-platform.ts; exit 0; fi
node --import tsx --test src/game/*.test.ts src/input.test.ts worker/*.test.ts
if [ "${1:-all}" = trace ]; then node --import tsx scripts/trace-team-stall.ts; exit 0; fi
if [ "${1:-all}" = logic ]; then exit 0; fi
node node_modules/vite/bin/vite.js build --configLoader runner
node node_modules/wrangler/bin/wrangler.js d1 migrations apply glorton-leaderboard --local --persist-to /tmp/d1
node node_modules/wrangler/bin/wrangler.js deploy --dry-run --outdir /tmp/worker-build
node node_modules/wrangler/bin/wrangler.js dev --local --persist-to /tmp/d1 --port 8787 > artifacts/worker.log 2>&1 &
WORKER_PID=$!
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
WEB_PID=$!
node node_modules/vite/bin/vite.js preview --configLoader runner --host 127.0.0.1 --port 5174 --strictPort > artifacts/preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$WORKER_PID" "$WEB_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const url="http://127.0.0.1:8787/api/leaderboard?opponents=2&stage=rooftop&stocks=3&itemFrequency=3&starItems=false";const check=()=>Promise.all([fetch(url).then(r=>{if(!r.ok)throw Error(r.status)}),fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status)})]).catch(()=>{if(++n>120)process.exit(1);setTimeout(check,250)});check();'
if [ "${1:-all}" = focused ]; then node node_modules/@playwright/test/cli.js test endurance-leaderboard.spec.ts endurance-d1.spec.ts endurance-retry.spec.ts team-lock.spec.ts player-profile.spec.ts; else node node_modules/@playwright/test/cli.js test; fi
