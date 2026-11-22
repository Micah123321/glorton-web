#!/bin/sh
set -eu
# This process runs in a new user/PID/network namespace with no host drives.
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p /work/artifacts /tmp/home
if [ "${ARENA_UNIT_ONLY:-0}" = 13 ] || [ "${ARENA_UNIT_ONLY:-0}" = 14 ]; then node node_modules/typescript/bin/tsc --noEmit; node --import tsx --test src/game/*.test.ts src/input.test.ts; node node_modules/vite/bin/vite.js build; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 12 ]; then node --import tsx --test src/game/combat-feel.test.ts; exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 11 ]; then node scripts/check-public-config.mjs; node node_modules/typescript/bin/tsc --noEmit; node node_modules/vite/bin/vite.js build; exit 0; fi
node scripts/source-manifest.mjs
printf 'OS isolation verified: host disk absent, user home absent, DNS absent.
'
if [ "${ARENA_UNIT_ONLY:-0}" != 2 ] && [ "${ARENA_UNIT_ONLY:-0}" != 3 ] && [ "${ARENA_UNIT_ONLY:-0}" != 4 ] && [ "${ARENA_UNIT_ONLY:-0}" != 13 ] && [ "${ARENA_UNIT_ONLY:-0}" != 14 ]; then node --import tsx --test src/game/engine.test.ts src/game/stage.test.ts src/input.test.ts; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 1 ]; then exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 10 ]; then node node_modules/typescript/bin/tsc --noEmit; node node_modules/vite/bin/vite.js build; exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 9 ]; then node node_modules/typescript/bin/tsc --noEmit; node --import tsx --test src/game/*.test.ts src/input.test.ts; node node_modules/vite/bin/vite.js build; exit 0; fi
node node_modules/vite/bin/vite.js --host 127.0.0.1 --port 5173 --strictPort > artifacts/isolated-vite.log 2>&1 &
SERVER_PID=$!
node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 5174 --strictPort > artifacts/isolated-preview.log 2>&1 &
PREVIEW_PID=$!
trap 'kill "$SERVER_PID" "$PREVIEW_PID" 2>/dev/null || true' EXIT
node -e 'let n=0; const check=()=>fetch("http://127.0.0.1:5173").then(r=>{if(!r.ok)throw Error(r.status);}).catch(()=>{if(++n>80)process.exit(1);setTimeout(check,100);});check();'
if [ "${ARENA_UNIT_ONLY:-0}" = 14 ]; then node node_modules/@playwright/test/cli.js test combat-feedback.spec.ts; exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 13 ]; then node node_modules/@playwright/test/cli.js test combat-feedback.spec.ts peach-rocket.spec.ts input-integration.spec.ts browser.spec.ts down-specials.spec.ts performance-trash.spec.ts trash-render.spec.ts; exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 2 ]; then node scripts/reference-audit.mjs; exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 7 ]; then node node_modules/typescript/bin/tsc --noEmit; node --import tsx --test src/game/camera.test.ts src/game/presentation.test.ts; node node_modules/@playwright/test/cli.js test smooth-camera.spec.ts input-stall.spec.ts; exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 8 ]; then node node_modules/typescript/bin/tsc --noEmit; node node_modules/vite/bin/vite.js build; node node_modules/@playwright/test/cli.js test; exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 6 ]; then node node_modules/@playwright/test/cli.js test performance-trash.spec.ts trash-render.spec.ts; exit 0; fi
if [ "${ARENA_UNIT_ONLY:-0}" = 3 ]; then node scripts/full-visual-check.mjs; exit 0; fi
node node_modules/@playwright/test/cli.js test
node scripts/visual-check.mjs
node scripts/audio-audit.mjs
