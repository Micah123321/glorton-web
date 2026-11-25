#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
node scripts/source-manifest.mjs
if [ "${1:-focused}" = core ]; then
 node --import tsx --test src/game/core-mechanics.test.ts src/input.test.ts src/game/snapshot.test.ts src/netcode.test.ts src/online-protocol.test.ts worker/rooms.test.ts
 exit 0
fi
node node_modules/typescript/bin/tsc --noEmit
node --import tsx --test --test-name-pattern="knockdown accepts|natural knockdown| getup attack|^getup attack|held hardware jump" src/game/engine.test.ts
if [ "${1:-focused}" = regression ]; then
 node --import tsx --test --test-name-pattern="movement uses twenty|default 60Hz runs exactly|one-second movement|action windows use accelerated|four human slots|explicit human/CPU|endurance forces one human|two down or three horizontal" src/game/engine.test.ts src/game/endurance.test.ts src/game/rain-duration.test.ts
 exit 0
fi
if [ "${1:-focused}" = smooth ] || [ "${1:-focused}" = jitter ] || [ "${1:-focused}" = mobile ] || [ "${1:-focused}" = remote ]; then
 node --import tsx --test src/netcode.test.ts src/online-protocol.test.ts src/game/presentation.test.ts src/game/remote-presentation.test.ts src/game/snapshot.test.ts src/input.test.ts src/touch-input.test.ts worker/rooms.test.ts
else
 node --import tsx --test src/game/core-mechanics.test.ts src/game/attack-response.test.ts src/game/locomotion-feedback.test.ts src/game/ai-navigation.test.ts src/game/super-cinematic.test.ts src/game/snapshot.test.ts src/game/presentation.test.ts src/netcode.test.ts src/online-protocol.test.ts src/input.test.ts src/touch-input.test.ts worker/rooms.test.ts
fi
if [ "${1:-focused}" = logic ]; then exit 0; fi
node node_modules/vite/bin/vite.js build --configLoader runner
node node_modules/wrangler/bin/wrangler.js d1 migrations apply glorton-leaderboard --local --persist-to /tmp/online-d1
node node_modules/wrangler/bin/wrangler.js dev --local --persist-to /tmp/online-d1 --port 8787 > artifacts/worker.log 2>&1 &
WORKER_PID=$!
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
WEB_PID=$!
node node_modules/vite/bin/vite.js preview --configLoader runner --host 127.0.0.1 --port 5174 --strictPort > artifacts/preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$WORKER_PID" "$WEB_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>Promise.all([fetch("http://127.0.0.1:8787/api/leaderboard?opponents=1&stage=rooftop&stocks=3&itemFrequency=3&starItems=false").then(r=>{if(!r.ok)throw Error(r.status)}),fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status)})]).catch(()=>{if(++n>120)process.exit(1);setTimeout(check,250)});check();'
if [ "${1:-focused}" = remote ]; then node node_modules/@playwright/test/cli.js test online.spec.ts --grep "remote alternating"; elif [ "${1:-focused}" = mobile ]; then node node_modules/@playwright/test/cli.js test online.spec.ts --grep "mobile guest repeated"; elif [ "${1:-focused}" = jitter ]; then node node_modules/@playwright/test/cli.js test online.spec.ts --grep "latency and jitter" --repeat-each 5; elif [ "${1:-focused}" = all ]; then node node_modules/@playwright/test/cli.js test online.spec.ts fullscreen.spec.ts touch-controls.spec.ts; else node node_modules/@playwright/test/cli.js test online.spec.ts tutorial-ultimate.spec.ts; fi
