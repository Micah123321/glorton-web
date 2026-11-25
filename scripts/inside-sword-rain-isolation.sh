#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
node scripts/source-manifest.mjs
node node_modules/typescript/bin/tsc --noEmit
if [ "${1:-all}" = duration ]; then
  node --import tsx --test src/game/rain-duration.test.ts src/game/ai-specials.test.ts src/game/snapshot.test.ts src/input.test.ts src/touch-input.test.ts src/super-input.test.ts
elif [ "${1:-all}" = focused ]; then
  node --import tsx --test src/game/sword-rain.test.ts src/game/balance.test.ts src/game/ai-specials.test.ts src/game/skill-balance.test.ts src/game/snapshot.test.ts src/game/super-specials.test.ts src/input.test.ts src/touch-input.test.ts src/super-input.test.ts
else
  node --import tsx --test src/game/*.test.ts src/input.test.ts src/touch-input.test.ts src/super-input.test.ts
fi
node node_modules/vite/bin/vite.js build --configLoader runner
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
WEB_PID=$!
trap 'kill "$WEB_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status);}).catch(()=>{if(++n>100)process.exit(1);setTimeout(check,100);});check();'
if [ "${1:-all}" != duration ]; then node scripts/check-sword-rain-live.mjs; fi
