#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
if [ "${1:-logic}" = scores ]; then
 node --import tsx --test src/leaderboard-rules.test.ts worker/global-board.test.ts src/game/stage.test.ts
 exit 0
fi
node node_modules/typescript/bin/tsc --noEmit
if [ "${1:-logic}" = logic ]; then
 node --import tsx --test src/game/*.test.ts src/*.test.ts worker/*.test.ts
elif [ "${1:-logic}" != ui ]; then
 node --import tsx --test src/game/p3-*.test.ts src/game/ai-navigation.test.ts src/game/endurance.test.ts src/game/presentation.test.ts src/game/snapshot.test.ts src/game/stage.test.ts src/leaderboard-rules.test.ts src/online-protocol.test.ts worker/rooms.test.ts worker/global-board.test.ts
 node --import tsx --test --test-name-pattern="time mode respawns|time winner" src/game/engine.test.ts
fi
node node_modules/vite/bin/vite.js build --configLoader runner
if [ "${1:-logic}" != browser ] && [ "${1:-logic}" != ui ]; then exit 0; fi
node node_modules/wrangler/bin/wrangler.js d1 migrations apply glorton-leaderboard --local --persist-to /tmp/p3p4-d1
node node_modules/wrangler/bin/wrangler.js dev --local --persist-to /tmp/p3p4-d1 --port 8787 > artifacts/worker.log 2>&1 &
WORKER_PID=$!
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
WEB_PID=$!
trap 'kill "$WORKER_PID" "$WEB_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>Promise.all([fetch("http://127.0.0.1:8787/api/leaderboard").then(r=>{if(!r.ok)throw Error(r.status)}),fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status)})]).catch(()=>{if(++n>120)process.exit(1);setTimeout(check,250)});check();'
node scripts/check-p3-p4-live.mjs
if [ "${1:-logic}" = browser ]; then node node_modules/@playwright/test/cli.js test tests/endurance-leaderboard.spec.ts tests/online.spec.ts; fi
