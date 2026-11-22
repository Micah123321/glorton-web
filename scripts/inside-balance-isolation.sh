#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p /work/artifacts /tmp/home
node scripts/source-manifest.mjs
printf 'Balance OS isolation verified: no host mounts, home or external network.\n'
node node_modules/typescript/bin/tsc --noEmit
node --import tsx --test src/game/*.test.ts src/input.test.ts
if [ "${1:-all}" = logic ]; then exit 0; fi
node node_modules/vite/bin/vite.js build --configLoader runner
node --import tsx scripts/balance-metrics.ts
node --import tsx scripts/balance-live-metrics.ts
node node_modules/vite/bin/vite.js --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
SERVER_PID=$!
node node_modules/vite/bin/vite.js preview --configLoader runner --host 127.0.0.1 --port 5174 --strictPort > artifacts/preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$SERVER_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status);}).catch(()=>{if(++n>80)process.exit(1);setTimeout(check,100);});check();'
if [ "${1:-all}" = focused ]; then
  node node_modules/@playwright/test/cli.js test balance.spec.ts coffee-special.spec.ts peach-rocket.spec.ts down-specials.spec.ts
else
  node node_modules/@playwright/test/cli.js test
fi
