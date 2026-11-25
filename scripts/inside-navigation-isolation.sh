#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p /work/artifacts /tmp/home
node scripts/source-manifest.mjs
if [ "${1:-all}" = jitter-baseline ] || [ "${1:-all}" = jitter-after ]; then node --import tsx scripts/measure-ai-navigation.ts; exit 0; fi

node node_modules/typescript/bin/tsc --noEmit
if [ "${1:-all}" = jitter-final ] || [ "${1:-all}" = jitter-check ]; then
 node --import tsx --test src/game/ai-navigation.test.ts src/game/engine.test.ts src/game/stage.test.ts src/input.test.ts
 node --import tsx scripts/measure-ai-navigation.ts
 if [ "${1:-all}" = jitter-check ]; then exit 0; fi
else
 node --import tsx --test src/game/*.test.ts src/input.test.ts
fi

if [ "${1:-all}" = logic ]; then exit 0; fi
node -e 'require("node:fs").writeFileSync("ai-verification.vite.mjs", "import config from \"./vite.config.ts\"; export default {...config,cacheDir:\"/tmp/glorton-ai-vite\"};")'
node node_modules/vite/bin/vite.js build --config ai-verification.vite.mjs --configLoader runner
node node_modules/vite/bin/vite.js --config ai-verification.vite.mjs --configLoader runner --host 127.0.0.1 --port 5173 --strictPort > artifacts/vite.log 2>&1 &
SERVER_PID=$!
node node_modules/vite/bin/vite.js preview --config ai-verification.vite.mjs --configLoader runner --host 127.0.0.1 --port 5174 --strictPort > artifacts/preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$SERVER_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node -e 'let n=0;const check=()=>fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status);}).catch(()=>{if(++n>80)process.exit(1);setTimeout(check,100);});check();'
node node_modules/@playwright/test/cli.js test ai-navigation.spec.ts ai-specials.spec.ts browser.spec.ts
