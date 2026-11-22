#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p /work/artifacts /tmp/home
node scripts/source-manifest.mjs
printf 'Coffee task OS isolation verified: no host drives, home or external network.
'
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build
node --import tsx --test src/game/engine.test.ts src/game/stage.test.ts src/input.test.ts
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
SERVER_PID=$!
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5174 --strictPort > artifacts/preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$SERVER_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status);}).catch(()=>{if(++n>80)process.exit(1);setTimeout(check,100);});check();'
node node_modules/@playwright/test/cli.js test coffee-special.spec.ts browser.spec.ts --grep 'coffee special|production build'
