#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
node scripts/source-manifest.mjs
node --import tsx --test src/game/*.test.ts src/input.test.ts src/touch-input.test.ts src/super-input.test.ts
if [ "${1:-all}" = logic ]; then exit 0; fi
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build --configLoader runner
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
WEB_PID=$!
trap 'kill "$WEB_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status);}).catch(()=>{if(++n>100)process.exit(1);setTimeout(check,100);});check();'
node scripts/check-super-live.mjs
node node_modules/@playwright/test/cli.js test attack-response.spec.ts combat-feedback.spec.ts input-integration.spec.ts input-stall.spec.ts down-specials.spec.ts touch-controls.spec.ts performance-trash.spec.ts
