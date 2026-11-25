#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
node scripts/source-manifest.mjs
node node_modules/typescript/bin/tsc --noEmit
node --import tsx --test src/game/super-respawn.test.ts src/game/snapshot.test.ts src/netcode.test.ts
node node_modules/vite/bin/vite.js build --configLoader runner
