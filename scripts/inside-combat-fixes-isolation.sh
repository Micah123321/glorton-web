#!/bin/sh
set -eu
test ! -e /mnt/e
test ! -e /home
test ! -e /etc/resolv.conf
mkdir -p artifacts /tmp/home
if [ "${1:-focused}" = typecheck ]; then node node_modules/typescript/bin/tsc --noEmit; exit 0; fi
node --import tsx --test src/game/combat-fixes.test.ts src/game/skill-balance.test.ts src/game/down-specials.test.ts src/game/ai-specials.test.ts src/game/team-lock.test.ts src/game/snapshot.test.ts src/game/combat-feel.test.ts
node --import tsx --test --test-name-pattern='coffee|rocket|projectile|aubergine later|role identity' src/game/engine.test.ts src/game/balance.test.ts src/game/game-feel.test.ts
node node_modules/vite/bin/vite.js build --configLoader runner
