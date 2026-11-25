#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
node scripts/source-manifest.mjs
node --import tsx --test src/game/super-buff.test.ts src/game/super-cinematic.test.ts src/game/snapshot.test.ts src/audio-super.test.ts src/netcode.test.ts
node node_modules/typescript/bin/tsc --noEmit
node node_modules/vite/bin/vite.js build --configLoader runner
