#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
printf 'OS isolation verified: no host drives, user profile or network.
'
node node_modules/typescript/bin/tsc --noEmit
node --import tsx --test src/game/canvas-host.test.ts src/game/presentation.test.ts src/game/remote-presentation.test.ts src/game/snapshot.test.ts src/game/original-assets.test.ts src/game/original-scenes.test.ts src/game/super-cinematic.test.ts src/netcode.test.ts src/render-resolution.test.ts
node node_modules/vite/bin/vite.js build
